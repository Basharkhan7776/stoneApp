import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  type CounterGeometry,
  createSink,
  deleteSink,
  getJob,
  getPricingCatalog,
  type Job,
  previewQuote,
  type PricingCatalog,
  type Sink,
  updateJob,
  updateSink,
  upsertShape,
} from '../api';
import { CounterDesigner } from '../components/CounterDesigner';
import {
  DEFAULT_DIMS,
  findSafeSinkPosition,
  normalizeShapeKind,
  parseCounterGeometry,
  type ShapeKind,
} from '../geometry';

const FALLBACK_MATERIALS = ['Granite', 'Quartz', 'Marble', 'Quartzite', 'Soapstone'];
const FALLBACK_EDGES = ['Eased', 'Bevel', 'Bullnose', 'Half Bullnose', 'Ogee'];
const FALLBACK_SINKS = ['Drop-in', 'Undermount', 'Farmhouse'];

interface DraftState {
  customerName: string;
  material: string;
  edgeProfile: string;
  shapeKind: ShapeKind;
  geometry: CounterGeometry;
  depthInches: number;
  sinks: Sink[];
}

type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

function formatMoney(amount: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
}

export function JobPage() {
  const id = Number(useParams().id);
  const queryClient = useQueryClient();

  const { data: job, error } = useQuery({
    queryKey: ['jobs', id],
    queryFn: () => getJob(id),
    enabled: Number.isFinite(id),
  });

  const { data: catalog } = useQuery<PricingCatalog>({
    queryKey: ['pricing-catalog'],
    queryFn: getPricingCatalog,
    staleTime: 5 * 60 * 1000,
  });

  const [draft, setDraft] = useState<DraftState | null>(null);
  const [previewDraft, setPreviewDraft] = useState<DraftState | null>(null);
  const [placingSinkType, setPlacingSinkType] = useState<string | null>(null);
  const [newSinkType, setNewSinkType] = useState<string>('Undermount');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);

  const initializedJobIdRef = useRef<number | null>(null);
  const persistedSinkIdsRef = useRef<Set<number>>(new Set());
  const tempSinkIdRef = useRef<number>(-1);
  const dirtyCounterRef = useRef<number>(0);
  const savedCounterRef = useRef<number>(0);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const latestDraftRef = useRef<DraftState | null>(null);

  useEffect(() => {
    latestDraftRef.current = draft;
  }, [draft]);

  // Initialize local draft once per loaded job
  useEffect(() => {
    if (!job || initializedJobIdRef.current === job.id) return;
    initializedJobIdRef.current = job.id;

    const savedShape = job.shapes?.[0];
    const shapeKind = normalizeShapeKind(savedShape?.shapeType);
    const depthInches =
      savedShape?.depthInches && savedShape.depthInches > 0 ? savedShape.depthInches : DEFAULT_DIMS.depth;
    const geometry = parseCounterGeometry(savedShape?.geometryJson, savedShape?.shapeType, depthInches);
    const sinks = job.sinks ?? [];

    persistedSinkIdsRef.current = new Set(sinks.map((s) => s.id));
    dirtyCounterRef.current = 0;
    savedCounterRef.current = 0;

    const initial: DraftState = {
      customerName: job.customerName,
      material: job.material || 'Granite',
      edgeProfile: job.edgeProfile || 'Eased',
      shapeKind,
      geometry,
      depthInches,
      sinks,
    };

    setDraft(initial);
    setPreviewDraft(initial);
    setSaveStatus(savedShape ? 'saved' : 'idle');
    setSaveError(null);
  }, [job]);

  const mutateDraft = useCallback((updater: (prev: DraftState) => DraftState) => {
    dirtyCounterRef.current += 1;
    setSaveStatus('pending');
    setSaveError(null);
    setDraft((prev) => (prev ? updater(prev) : prev));
  }, []);

  // Debounce live quote preview (150ms)
  useEffect(() => {
    if (!draft) return;
    const timer = window.setTimeout(() => {
      setPreviewDraft(draft);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [draft]);

  // Persist draft cleanly via sequential queue
  const persistNow = useCallback(
    (loadedJob: Job) => {
      const targetVersion = dirtyCounterRef.current;
      const snapshot = latestDraftRef.current;
      if (!snapshot || targetVersion <= savedCounterRef.current) return;

      saveChainRef.current = saveChainRef.current.then(async () => {
        const latestAtStart = latestDraftRef.current;
        if (!latestAtStart) return;
        const versionAtStart = dirtyCounterRef.current;
        if (versionAtStart <= savedCounterRef.current) return;

        setSaveStatus('saving');
        setSaveError(null);

        try {
          await updateJob({
            id: loadedJob.id,
            customerName: latestAtStart.customerName.trim() || loadedJob.customerName,
            material: latestAtStart.material,
            edgeProfile: latestAtStart.edgeProfile,
            createdDate: loadedJob.createdDate,
          });

          await upsertShape(loadedJob.id, {
            shapeType: latestAtStart.shapeKind,
            depthInches: latestAtStart.depthInches,
            geometryJson: JSON.stringify(latestAtStart.geometry),
          });

          const currentIds = new Set(latestAtStart.sinks.filter((s) => s.id > 0).map((s) => s.id));
          for (const existingId of Array.from(persistedSinkIdsRef.current)) {
            if (!currentIds.has(existingId)) {
              await deleteSink(existingId);
              persistedSinkIdsRef.current.delete(existingId);
            }
          }

          const idRemap = new Map<number, number>();
          for (const sink of latestAtStart.sinks) {
            if (sink.id < 0) {
              const created = await createSink(loadedJob.id, {
                type: sink.type,
                x: sink.x,
                y: sink.y,
                quantity: sink.quantity,
              });
              persistedSinkIdsRef.current.add(created.id);
              idRemap.set(sink.id, created.id);
            } else {
              await updateSink(sink);
              persistedSinkIdsRef.current.add(sink.id);
            }
          }

          if (idRemap.size > 0) {
            setDraft((prev) =>
              prev
                ? {
                    ...prev,
                    sinks: prev.sinks.map((s) =>
                      idRemap.has(s.id) ? { ...s, id: idRemap.get(s.id)! } : s,
                    ),
                  }
                : prev,
            );
          }

          savedCounterRef.current = Math.max(savedCounterRef.current, versionAtStart);
          queryClient.invalidateQueries({ queryKey: ['jobs'] });

          if (dirtyCounterRef.current === savedCounterRef.current) {
            setSaveStatus('saved');
          } else {
            setSaveStatus('pending');
          }
        } catch (err) {
          setSaveStatus('error');
          setSaveError(err instanceof Error ? err.message : 'Failed to save changes');
        }
      });
    },
    [queryClient],
  );

  // Debounced auto-save (750ms after edits settle)
  useEffect(() => {
    if (!job || !draft) return;
    if (dirtyCounterRef.current <= savedCounterRef.current) return;

    const timer = window.setTimeout(() => {
      persistNow(job);
    }, 750);

    return () => window.clearTimeout(timer);
  }, [draft, job, persistNow]);

  const { data: quote, isFetching: quoteLoading } = useQuery({
    queryKey: ['quote-preview', id, previewDraft],
    enabled: !!previewDraft,
    placeholderData: (prev) => prev,
    queryFn: () =>
      previewQuote({
        material: previewDraft!.material,
        edgeProfile: previewDraft!.edgeProfile,
        shape: {
          shapeType: previewDraft!.shapeKind,
          depthInches: previewDraft!.depthInches,
          geometryJson: JSON.stringify(previewDraft!.geometry),
        },
        sinks: previewDraft!.sinks,
      }),
  });

  const materials = useMemo(
    () => (catalog ? Object.keys(catalog.materialsPerSqFt) : FALLBACK_MATERIALS),
    [catalog],
  );
  const edgeProfiles = useMemo(
    () => (catalog ? Object.keys(catalog.edgeProfilesPerLinearFt) : FALLBACK_EDGES),
    [catalog],
  );
  const sinkTypes = useMemo(
    () => (catalog ? Object.keys(catalog.sinkCutouts) : FALLBACK_SINKS),
    [catalog],
  );

  if (error) return <p className="errors">{error.message}</p>;
  if (!job || !draft) return <p className="muted">Loading job…</p>;

  const handleAddSinkAt = (x: number, y: number, type: string) => {
    const tempId = tempSinkIdRef.current--;
    mutateDraft((prev) => ({
      ...prev,
      sinks: [...prev.sinks, { id: tempId, jobId: job.id, type, x, y, quantity: 1 }],
    }));
    setPlacingSinkType(null);
  };

  const handleQuickAddSink = () => {
    const pos = findSafeSinkPosition(draft.geometry.vertices);
    handleAddSinkAt(pos.x, pos.y, newSinkType);
  };

  return (
    <div className="grid gap-4">
      {/* Top Job Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to="/" className="muted text-xs no-underline hover:underline">
            ← Back to jobs
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="m-0">{draft.customerName || job.customerName}</h1>
            {saveStatus === 'saving' && <span className="badge badge-saving">Saving…</span>}
            {saveStatus === 'pending' && <span className="badge badge-saving">Syncing changes…</span>}
            {saveStatus === 'saved' && <span className="badge badge-saved">Saved</span>}
            {saveStatus === 'error' && (
              <button
                type="button"
                onClick={() => persistNow(job)}
                className="button-danger text-xs"
              >
                Save failed — Retry
              </button>
            )}
          </div>
          {saveError && <p className="errors mt-2 text-xs">{saveError}</p>}
        </div>
      </div>

      {/* 2-Pane Workspace */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* Left: SVG Countertop Designer */}
        <CounterDesigner
          material={draft.material}
          shapeKind={draft.shapeKind}
          geometry={draft.geometry}
          depthInches={draft.depthInches}
          sinks={draft.sinks}
          placingSinkType={placingSinkType}
          onCancelPlaceSink={() => setPlacingSinkType(null)}
          onPlaceSink={(x, y) => {
            if (placingSinkType) handleAddSinkAt(x, y, placingSinkType);
          }}
          onMoveSink={(sinkId, x, y) => {
            mutateDraft((prev) => ({
              ...prev,
              sinks: prev.sinks.map((s) => (s.id === sinkId ? { ...s, x, y } : s)),
            }));
          }}
          onChangeShape={(kind, geometry, depthInches) => {
            mutateDraft((prev) => ({
              ...prev,
              shapeKind: kind,
              geometry,
              depthInches,
            }));
          }}
        />

        {/* Right: Specs, Sinks & Live Quote */}
        <div className="grid gap-4">
          {/* Specifications */}
          <section className="card grid gap-3">
            <h2 className="m-0">Specifications</h2>
            <label className="grid gap-1 text-xs font-medium">
              <span>Customer Name</span>
              <input
                className="input"
                value={draft.customerName}
                onChange={(e) =>
                  mutateDraft((prev) => ({ ...prev, customerName: e.target.value }))
                }
              />
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="grid gap-1 text-xs font-medium">
                <span>Material</span>
                <select
                  className="input"
                  value={draft.material}
                  onChange={(e) => mutateDraft((prev) => ({ ...prev, material: e.target.value }))}
                >
                  {materials.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid gap-1 text-xs font-medium">
                <span>Edge Profile</span>
                <select
                  className="input"
                  value={draft.edgeProfile}
                  onChange={(e) =>
                    mutateDraft((prev) => ({ ...prev, edgeProfile: e.target.value }))
                  }
                >
                  {edgeProfiles.map((edge) => (
                    <option key={edge} value={edge}>
                      {edge}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          {/* Sinks */}
          <section className="card grid gap-3">
            <div className="flex items-center justify-between">
              <h2 className="m-0">Sinks</h2>
              <span className="muted text-xs">{draft.sinks.length} placed</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                className="input flex-1 text-xs"
                value={newSinkType}
                onChange={(e) => setNewSinkType(e.target.value)}
              >
                {sinkTypes.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              <button type="button" className="button text-xs" onClick={handleQuickAddSink}>
                + Add
              </button>
              <button
                type="button"
                className={placingSinkType ? 'pill pill-active text-xs' : 'button-ghost text-xs'}
                onClick={() =>
                  setPlacingSinkType((curr) => (curr ? null : newSinkType))
                }
              >
                {placingSinkType ? 'Click counter…' : 'Place on SVG'}
              </button>
            </div>

            {draft.sinks.length > 0 && (
              <div className="grid gap-2">
                {draft.sinks.map((sink) => (
                  <div
                    key={sink.id}
                    className="flex items-center justify-between gap-2 rounded border border-line bg-canvas px-2.5 py-1.5 text-xs"
                  >
                    <div>
                      <div className="font-semibold">{sink.type}</div>
                      <div className="muted">
                        ({sink.x.toFixed(1)}", {sink.y.toFixed(1)}")
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <label className="muted flex items-center gap-1">
                        Qty
                        <input
                          type="number"
                          min={1}
                          max={10}
                          className="input w-14 py-0.5 text-center text-xs"
                          value={sink.quantity}
                          onChange={(e) => {
                            const qty = Math.max(1, Number(e.target.value) || 1);
                            mutateDraft((prev) => ({
                              ...prev,
                              sinks: prev.sinks.map((s) =>
                                s.id === sink.id ? { ...s, quantity: qty } : s,
                              ),
                            }));
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        className="button-danger py-0.5 text-xs"
                        onClick={() =>
                          mutateDraft((prev) => ({
                            ...prev,
                            sinks: prev.sinks.filter((s) => s.id !== sink.id),
                          }))
                        }
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Live Itemized Quote */}
          <section className="card grid gap-3">
            <div className="flex items-center justify-between">
              <h2 className="m-0">Live Estimate</h2>
              {quoteLoading && <span className="muted text-xs">Updating…</span>}
            </div>

            {quote?.metrics?.isValid && (
              <div className="grid grid-cols-2 gap-2 rounded bg-surface-alt p-2.5 text-xs">
                <div>
                  <span className="muted">Area:</span>{' '}
                  <strong>{quote.metrics.areaSqFt.toFixed(2)} sq ft</strong>
                </div>
                <div>
                  <span className="muted">Finished Edge:</span>{' '}
                  <strong>{quote.metrics.finishedLinearFt.toFixed(2)} lin ft</strong>
                </div>
                <div>
                  <span className="muted">Inside Seams:</span>{' '}
                  <strong>{quote.metrics.insideCornerCount}</strong>
                </div>
                <div>
                  <span className="muted">Angled Cuts:</span>{' '}
                  <strong>{quote.metrics.angledCornerCount}</strong>
                </div>
              </div>
            )}

            {quote?.warnings && quote.warnings.length > 0 && (
              <div className="warnings text-xs">
                {quote.warnings.map((w, idx) => (
                  <div key={idx}>{w}</div>
                ))}
              </div>
            )}

            {quote && quote.lines.length > 0 ? (
              <table>
                <tbody>
                  {quote.lines.map((line, idx) => (
                    <tr key={idx}>
                      <td className="px-0 py-1.5 text-xs">{line.label}</td>
                      <td className="px-0 py-1.5 text-right text-xs font-medium whitespace-nowrap">
                        {formatMoney(line.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td className="border-t-2 border-line px-0 pt-2.5 text-sm font-bold">Total</td>
                    <td className="border-t-2 border-line px-0 pt-2.5 text-right text-base font-bold text-brand">
                      {formatMoney(quote.total)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            ) : (
              <p className="muted m-0 text-xs">Draw a valid countertop shape to see pricing.</p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
