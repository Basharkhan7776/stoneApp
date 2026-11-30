import { type PointerEvent as ReactPointerEvent, useMemo, useRef, useState } from 'react';
import type { CornerType, CounterGeometry, GeometryPoint, Sink } from '../api';
import {
  buildTemplateGeometry,
  clampDim,
  classifyCorners,
  DEFAULT_DIMS,
  edgeLengthInches,
  getBoundingBox,
  inferTemplateDims,
  isPointInsidePolygon,
  nextCornerType,
  type ShapeKind,
  splitEdgeAtMidpoint,
  type TemplateDims,
} from '../geometry';

interface CounterDesignerProps {
  material: string;
  shapeKind: ShapeKind;
  geometry: CounterGeometry;
  depthInches: number;
  sinks: Sink[];
  placingSinkType: string | null;
  onCancelPlaceSink: () => void;
  onPlaceSink: (x: number, y: number) => void;
  onMoveSink: (sinkId: number, x: number, y: number) => void;
  onChangeShape: (kind: ShapeKind, geometry: CounterGeometry, depthInches: number) => void;
}

type DragState =
  | { type: 'vertex'; index: number }
  | { type: 'sink'; sinkId: number }
  | { type: 'dim'; target: 'width' | 'depth' | 'rightHeight' | 'leftHeight' }
  | null;

const MATERIAL_FILLS: Record<string, string> = {
  Granite: '#e2e5ea',
  Quartz: '#f8fafc',
  Marble: '#f1f5f9',
  Quartzite: '#e9eef3',
  Soapstone: '#cbd5e1',
};

const CORNER_BADGES: Record<CornerType, { color: string; short: string }> = {
  Square: { color: '#1d5fa8', short: '' },
  Radius: { color: '#d97706', short: 'R' },
  Clipped: { color: '#0f766e', short: 'C' },
  Mitered: { color: '#7c3aed', short: 'M' },
};

export function CounterDesigner({
  material,
  shapeKind,
  geometry,
  depthInches,
  sinks,
  placingSinkType,
  onCancelPlaceSink,
  onPlaceSink,
  onMoveSink,
  onChangeShape,
}: CounterDesignerProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragState, setDragState] = useState<DragState>(null);
  const [freehandPoints, setFreehandPoints] = useState<GeometryPoint[] | null>(null);
  const [cursorInch, setCursorInch] = useState<{ x: number; y: number } | null>(null);

  const dims = useMemo(
    () => inferTemplateDims(shapeKind, geometry, depthInches),
    [shapeKind, geometry, depthInches],
  );

  const activeVertices = freehandPoints ?? geometry.vertices;
  const box = useMemo(() => {
    const b = getBoundingBox(activeVertices);
    if (freehandPoints) {
      return {
        minX: Math.min(0, b.minX),
        minY: Math.min(0, b.minY),
        width: Math.max(120, b.width + 24),
        height: Math.max(84, b.height + 24),
      };
    }
    return b;
  }, [activeVertices, freehandPoints]);

  const pad = 22;
  const viewBox = `${box.minX - pad} ${box.minY - pad} ${box.width + pad * 2} ${box.height + pad * 2}`;

  const cornerKinds = useMemo(() => classifyCorners(geometry.vertices), [geometry.vertices]);
  const stoneFill = MATERIAL_FILLS[material] ?? '#f1f5f9';

  // Compute signed area orientation for outward edge label offsets
  const signedArea = useMemo(() => {
    const v = geometry.vertices;
    let sum = 0;
    for (let i = 0; i < v.length; i++) {
      const next = v[(i + 1) % v.length];
      sum += v[i].x * next.y - next.x * v[i].y;
    }
    return sum;
  }, [geometry.vertices]);

  const toSvgInches = (clientX: number, clientY: number, fine = false): { x: number; y: number } => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const local = pt.matrixTransform(ctm.inverse());
    const step = fine ? 0.1 : 0.5;
    return {
      x: Math.round(local.x / step) * step,
      y: Math.round(local.y / step) * step,
    };
  };

  const handleSelectKind = (nextKind: ShapeKind) => {
    setFreehandPoints(null);
    if (nextKind === 'Custom') {
      onChangeShape('Custom', geometry, depthInches);
      return;
    }
    const nextGeom = buildTemplateGeometry(nextKind, dims, geometry);
    onChangeShape(nextKind, nextGeom, dims.depth);
  };

  const handleDimChange = (patch: Partial<TemplateDims>) => {
    const nextDims = { ...dims, ...patch };
    const targetKind = shapeKind === 'Custom' ? 'Rectangle' : shapeKind;
    const nextGeom = buildTemplateGeometry(targetKind, nextDims, geometry);
    onChangeShape(targetKind, nextGeom, nextDims.depth);
  };

  const handleToggleEdge = (index: number) => {
    const edges = geometry.vertices.map((_, i) => ({
      isFinished:
        geometry.edges && i < geometry.edges.length ? geometry.edges[i].isFinished : true,
    }));
    edges[index] = { isFinished: !edges[index].isFinished };
    onChangeShape(shapeKind, { vertices: geometry.vertices, edges }, depthInches);
  };

  const handleCycleCorner = (index: number) => {
    if (cornerKinds[index] === 'inside') return;
    const vertices = geometry.vertices.map((v, i) =>
      i === index ? { ...v, cornerType: nextCornerType(v.cornerType) } : v,
    );
    onChangeShape(shapeKind, { ...geometry, vertices }, depthInches);
  };

  const handleSplitEdge = (edgeIndex: number) => {
    const split = splitEdgeAtMidpoint(geometry, edgeIndex);
    onChangeShape('Custom', split, depthInches);
  };

  const handleDeleteVertex = (index: number) => {
    if (geometry.vertices.length <= 3) return;
    const vertices = geometry.vertices.filter((_, i) => i !== index);
    const edges = (geometry.edges ?? geometry.vertices.map(() => ({ isFinished: true }))).filter(
      (_, i) => i !== index,
    );
    onChangeShape('Custom', { vertices, edges }, depthInches);
  };

  const finishFreehand = (pts: GeometryPoint[]) => {
    if (pts.length < 3) return;
    const edges = pts.map(() => ({ isFinished: true }));
    setFreehandPoints(null);
    setCursorInch(null);
    onChangeShape('Custom', { vertices: pts, edges }, depthInches);
  };

  const handleCanvasPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    const pt = toSvgInches(e.clientX, e.clientY, e.shiftKey);

    if (freehandPoints !== null) {
      if (freehandPoints.length >= 3) {
        const first = freehandPoints[0];
        if (Math.hypot(pt.x - first.x, pt.y - first.y) <= 4) {
          finishFreehand(freehandPoints);
          return;
        }
      }
      setFreehandPoints([...freehandPoints, { x: pt.x, y: pt.y, cornerType: 'Square' }]);
      return;
    }

    if (placingSinkType) {
      if (isPointInsidePolygon(pt.x, pt.y, geometry.vertices)) {
        onPlaceSink(pt.x, pt.y);
      }
    }
  };

  const handleCanvasPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const pt = toSvgInches(e.clientX, e.clientY, e.shiftKey);

    if (freehandPoints !== null) {
      setCursorInch(pt);
      return;
    }

    if (!dragState) return;

    if (dragState.type === 'sink') {
      if (isPointInsidePolygon(pt.x, pt.y, geometry.vertices)) {
        onMoveSink(dragState.sinkId, pt.x, pt.y);
      }
      return;
    }

    if (dragState.type === 'vertex') {
      const vertices = geometry.vertices.map((v, i) =>
        i === dragState.index ? { ...v, x: pt.x, y: pt.y } : v,
      );
      onChangeShape('Custom', { ...geometry, vertices }, depthInches);
      return;
    }

    if (dragState.type === 'dim') {
      const originX = geometry.vertices[0]?.x ?? 0;
      const originY = geometry.vertices[0]?.y ?? 0;
      if (dragState.target === 'width') {
        handleDimChange({ width: clampDim(pt.x - originX, Math.max(24, dims.depth * 2 + 12), 240) });
      } else if (dragState.target === 'depth') {
        handleDimChange({ depth: clampDim(pt.y - originY, 12, 60) });
      } else if (dragState.target === 'rightHeight') {
        handleDimChange({ rightHeight: clampDim(pt.y - originY, dims.depth + 12, 200) });
      } else if (dragState.target === 'leftHeight') {
        handleDimChange({ leftHeight: clampDim(pt.y - originY, dims.depth + 12, 200) });
      }
    }
  };

  const handleCanvasPointerUp = () => {
    if (dragState) setDragState(null);
  };

  const polygonPoints = geometry.vertices.map((v) => `${v.x},${v.y}`).join(' ');
  const ori = Math.sign(signedArea) || 1;

  return (
    <div className="card grid gap-3">
      {/* Simple Shape Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['Rectangle', 'L', 'U', 'Custom'] as ShapeKind[]).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => handleSelectKind(kind)}
              className={shapeKind === kind ? 'pill pill-active' : 'pill'}
            >
              {kind === 'L' ? 'L-Shape' : kind === 'U' ? 'U-Shape' : kind}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {placingSinkType && (
            <button type="button" className="button-ghost text-xs" onClick={onCancelPlaceSink}>
              Cancel sink placement
            </button>
          )}
          {shapeKind === 'Custom' && (
            <>
              {freehandPoints === null ? (
                <button
                  type="button"
                  className="button-ghost text-xs"
                  onClick={() => setFreehandPoints([])}
                >
                  Draw Freehand
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    className="button text-xs"
                    disabled={freehandPoints.length < 3}
                    onClick={() => finishFreehand(freehandPoints)}
                  >
                    Finish ({freehandPoints.length} pts)
                  </button>
                  <button
                    type="button"
                    className="button-ghost text-xs"
                    onClick={() => {
                      setFreehandPoints(null);
                      setCursorInch(null);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              )}
              <button
                type="button"
                className="button-ghost text-xs"
                onClick={() =>
                  onChangeShape(
                    'Rectangle',
                    buildTemplateGeometry('Rectangle', DEFAULT_DIMS),
                    DEFAULT_DIMS.depth,
                  )
                }
              >
                Reset
              </button>
            </>
          )}
        </div>
      </div>

      {/* Contextual Dimension Inputs */}
      {shapeKind !== 'Custom' ? (
        <div className="flex flex-wrap items-end gap-3 text-xs">
          <label className="grid gap-1 font-medium">
            <span>{shapeKind === 'U' ? 'Back Width (in)' : 'Width (in)'}</span>
            <input
              type="number"
              className="input w-24"
              min={24}
              max={240}
              step={0.5}
              value={dims.width}
              onChange={(e) => handleDimChange({ width: Number(e.target.value) })}
            />
          </label>
          <label className="grid gap-1 font-medium">
            <span>Depth (in)</span>
            <input
              type="number"
              className="input w-22"
              min={12}
              max={60}
              step={0.5}
              value={dims.depth}
              onChange={(e) => handleDimChange({ depth: Number(e.target.value) })}
            />
          </label>
          {shapeKind === 'U' && (
            <label className="grid gap-1 font-medium">
              <span>Left Leg (in)</span>
              <input
                type="number"
                className="input w-24"
                min={dims.depth + 12}
                max={200}
                step={0.5}
                value={dims.leftHeight}
                onChange={(e) => handleDimChange({ leftHeight: Number(e.target.value) })}
              />
            </label>
          )}
          {(shapeKind === 'L' || shapeKind === 'U') && (
            <label className="grid gap-1 font-medium">
              <span>Right Leg (in)</span>
              <input
                type="number"
                className="input w-24"
                min={dims.depth + 12}
                max={200}
                step={0.5}
                value={dims.rightHeight}
                onChange={(e) => handleDimChange({ rightHeight: Number(e.target.value) })}
              />
            </label>
          )}
        </div>
      ) : (
        <p className="muted m-0 text-xs">
          {freehandPoints !== null
            ? 'Click points on the grid to plot corners, then click the first point or "Finish".'
            : 'Drag corners for non-90° angles, click "+" on an edge to add a bumpout, or double-click a corner to remove it.'}
        </p>
      )}

      {/* Interactive SVG Canvas */}
      <div
        className={`relative overflow-hidden rounded-md border border-line bg-[#fafbfc] select-none ${
          placingSinkType || freehandPoints !== null ? 'cursor-crosshair' : 'cursor-default'
        }`}
      >
        {placingSinkType && (
          <div className="pointer-events-none absolute top-2 left-2 z-10 rounded bg-brand px-2.5 py-1 text-xs font-medium text-white shadow">
            Click inside the counter to place {placingSinkType} sink
          </div>
        )}

        <svg
          ref={svgRef}
          viewBox={viewBox}
          className="block h-[420px] w-full touch-none"
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerLeave={handleCanvasPointerUp}
        >
          <defs>
            <pattern id="minorGrid" width="6" height="6" patternUnits="userSpaceOnUse">
              <path d="M 6 0 L 0 0 0 6" fill="none" stroke="#eef2f6" strokeWidth="0.3" />
            </pattern>
            <pattern id="majorGrid" width="12" height="12" patternUnits="userSpaceOnUse">
              <rect width="12" height="12" fill="url(#minorGrid)" />
              <path d="M 12 0 L 0 0 0 12" fill="none" stroke="#dde4ec" strokeWidth="0.45" />
            </pattern>
          </defs>

          <rect
            x={box.minX - pad}
            y={box.minY - pad}
            width={box.width + pad * 2}
            height={box.height + pad * 2}
            fill="url(#majorGrid)"
          />

          {/* Freehand Drawing Preview */}
          {freehandPoints !== null ? (
            <g>
              {freehandPoints.length > 0 && (
                <polyline
                  fill="none"
                  stroke="#1d5fa8"
                  strokeWidth={1.6}
                  points={[
                    ...freehandPoints.map((p) => `${p.x},${p.y}`),
                    ...(cursorInch ? [`${cursorInch.x},${cursorInch.y}`] : []),
                  ].join(' ')}
                />
              )}
              {freehandPoints.map((p, idx) => (
                <circle
                  key={idx}
                  cx={p.x}
                  cy={p.y}
                  r={idx === 0 && freehandPoints.length >= 3 ? 2.6 : 1.8}
                  fill={idx === 0 ? '#16a34a' : '#1d5fa8'}
                  stroke="#fff"
                  strokeWidth={0.6}
                />
              ))}
            </g>
          ) : (
            <g>
              {/* Countertop Slab Polygon */}
              <polygon points={polygonPoints} fill={stoneFill} stroke="none" />

              {/* Inside Seam Markers */}
              {geometry.vertices.map((curr, i) => {
                if (cornerKinds[i] !== 'inside') return null;
                const prev = geometry.vertices[(i - 1 + geometry.vertices.length) % geometry.vertices.length];
                const next = geometry.vertices[(i + 1) % geometry.vertices.length];
                const u1x = prev.x - curr.x;
                const u1y = prev.y - curr.y;
                const u2x = next.x - curr.x;
                const u2y = next.y - curr.y;
                const l1 = Math.hypot(u1x, u1y) || 1;
                const l2 = Math.hypot(u2x, u2y) || 1;
                // Bisector pointing back into the slab
                const bx = -(u1x / l1 + u2x / l2);
                const by = -(u1y / l1 + u2y / l2);
                const bl = Math.hypot(bx, by) || 1;
                const seamLen = Math.min(dims.depth * 1.15, 30);
                return (
                  <line
                    key={`seam-${i}`}
                    x1={curr.x}
                    y1={curr.y}
                    x2={curr.x + (bx / bl) * seamLen}
                    y2={curr.y + (by / bl) * seamLen}
                    stroke="#64748b"
                    strokeWidth={0.9}
                    strokeDasharray="2 1.5"
                  />
                );
              })}

              {/* Edges (Clickable to Toggle Exposed vs Wall) */}
              {geometry.vertices.map((a, i) => {
                const b = geometry.vertices[(i + 1) % geometry.vertices.length];
                const isFinished =
                  geometry.edges && i < geometry.edges.length ? geometry.edges[i].isFinished : true;
                const len = edgeLengthInches(a, b);
                const mx = (a.x + b.x) / 2;
                const my = (a.y + b.y) / 2;
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const segLen = Math.hypot(dx, dy) || 1;
                // Outward normal relative to polygon winding
                const nx = (dy / segLen) * ori;
                const ny = (-dx / segLen) * ori;
                const lx = mx + nx * 6.5;
                const ly = my + ny * 6.5;

                return (
                  <g key={`edge-${i}`}>
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={isFinished ? '#1d5fa8' : '#94a3b8'}
                      strokeWidth={isFinished ? 2.1 : 1.3}
                      strokeDasharray={isFinished ? undefined : '3 2'}
                      strokeLinecap="round"
                    />
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke="transparent"
                      strokeWidth={7}
                      className="cursor-pointer"
                      onPointerDown={(e) => {
                        if (placingSinkType) return;
                        e.stopPropagation();
                        handleToggleEdge(i);
                      }}
                    >
                      <title>
                        {`${len.toFixed(1)}" — ${isFinished ? 'Exposed edge (click to mark Wall)' : 'Wall edge (click to mark Exposed)'}`}
                      </title>
                    </line>

                    {len >= 8 && (
                      <text
                        x={lx}
                        y={ly}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize={4.2}
                        fontWeight={600}
                        fill={isFinished ? '#1d5fa8' : '#64748b'}
                        className="pointer-events-none"
                      >
                        {Number.isInteger(len) ? `${len}"` : `${len.toFixed(1)}"`}
                      </text>
                    )}

                    {/* Edge Split Handle in Custom Mode */}
                    {shapeKind === 'Custom' && len >= 12 && (
                      <g
                        className="cursor-pointer"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          handleSplitEdge(i);
                        }}
                      >
                        <circle cx={mx} cy={my} r={2.2} fill="#fff" stroke="#1d5fa8" strokeWidth={0.7} />
                        <text
                          x={mx}
                          y={my}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={3.4}
                          fontWeight={700}
                          fill="#1d5fa8"
                          className="pointer-events-none"
                        >
                          +
                        </text>
                        <title>Split edge to add bumpout or angle</title>
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Sinks */}
              {sinks.map((sink) => {
                const isFarm = sink.type.toLowerCase() === 'farmhouse';
                const w = isFarm ? 28 : 24;
                const h = isFarm ? 20 : 17;
                return (
                  <g
                    key={sink.id}
                    transform={`translate(${sink.x}, ${sink.y})`}
                    className="cursor-grab active:cursor-grabbing"
                    onPointerDown={(e) => {
                      if (placingSinkType) return;
                      e.stopPropagation();
                      setDragState({ type: 'sink', sinkId: sink.id });
                    }}
                  >
                    <rect
                      x={-w / 2}
                      y={-h / 2}
                      width={w}
                      height={h}
                      rx={isFarm ? 1 : 2.5}
                      fill="#ffffff"
                      stroke="#334155"
                      strokeWidth={1}
                    />
                    <rect
                      x={-w / 2 + 1.8}
                      y={-h / 2 + 1.8}
                      width={w - 3.6}
                      height={h - 3.6}
                      rx={1.5}
                      fill="#e2e8f0"
                      stroke="#64748b"
                      strokeWidth={0.5}
                    />
                    <circle cx={0} cy={-1.5} r={1.2} fill="#475569" />
                    <text
                      x={0}
                      y={h / 2 - 3.2}
                      textAnchor="middle"
                      fontSize={2.8}
                      fontWeight={600}
                      fill="#334155"
                      className="pointer-events-none"
                    >
                      {sink.type}
                      {sink.quantity > 1 ? ` ×${sink.quantity}` : ''}
                    </text>
                  </g>
                );
              })}

              {/* Corner Nodes */}
              {geometry.vertices.map((v, i) => {
                const kind = cornerKinds[i];
                if (kind === 'inside' && shapeKind !== 'Custom') return null;
                const badge = CORNER_BADGES[v.cornerType] ?? CORNER_BADGES.Square;
                return (
                  <g
                    key={`corner-${i}`}
                    className={shapeKind === 'Custom' ? 'cursor-move' : 'cursor-pointer'}
                    onPointerDown={(e) => {
                      if (placingSinkType) return;
                      e.stopPropagation();
                      if (shapeKind === 'Custom') {
                        setDragState({ type: 'vertex', index: i });
                      } else {
                        handleCycleCorner(i);
                      }
                    }}
                    onClick={(e) => {
                      if (shapeKind === 'Custom' && !dragState) {
                        e.stopPropagation();
                      }
                    }}
                    onDoubleClick={(e) => {
                      if (shapeKind === 'Custom') {
                        e.stopPropagation();
                        handleDeleteVertex(i);
                      }
                    }}
                  >
                    <circle
                      cx={v.x}
                      cy={v.y}
                      r={badge.short && kind === 'outside' ? 3.2 : shapeKind === 'Custom' ? 2.5 : 2.2}
                      fill={kind === 'inside' ? '#64748b' : badge.color}
                      stroke="#fff"
                      strokeWidth={0.7}
                    />
                    {badge.short && kind === 'outside' && (
                      <text
                        x={v.x}
                        y={v.y}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize={3.4}
                        fontWeight={700}
                        fill="#fff"
                        className="pointer-events-none"
                      >
                        {badge.short}
                      </text>
                    )}
                    <title>
                      {shapeKind === 'Custom'
                        ? `(${v.x}", ${v.y}") — Drag to move, double-click to remove`
                        : `${v.cornerType} corner — click to cycle Square / Radius / Clipped / Mitered`}
                    </title>
                  </g>
                );
              })}

              {/* Template Dimension Drag Handles */}
              {shapeKind !== 'Custom' && (
                <>
                  {/* Width handle (right side) */}
                  <circle
                    cx={box.minX + dims.width}
                    cy={box.minY + (shapeKind === 'Rectangle' ? dims.depth / 2 : dims.rightHeight / 2)}
                    r={2.4}
                    fill="#1d5fa8"
                    stroke="#fff"
                    strokeWidth={0.8}
                    className="cursor-ew-resize"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setDragState({ type: 'dim', target: 'width' });
                    }}
                  >
                    <title>Drag to resize width</title>
                  </circle>

                  {/* Depth or Right Leg handle */}
                  <circle
                    cx={
                      shapeKind === 'Rectangle'
                        ? box.minX + dims.width / 2
                        : box.minX + dims.width - dims.depth / 2
                    }
                    cy={box.minY + (shapeKind === 'Rectangle' ? dims.depth : dims.rightHeight)}
                    r={2.4}
                    fill="#1d5fa8"
                    stroke="#fff"
                    strokeWidth={0.8}
                    className="cursor-ns-resize"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setDragState({
                        type: 'dim',
                        target: shapeKind === 'Rectangle' ? 'depth' : 'rightHeight',
                      });
                    }}
                  >
                    <title>
                      {shapeKind === 'Rectangle' ? 'Drag to resize depth' : 'Drag to resize right leg'}
                    </title>
                  </circle>

                  {/* Left Leg handle for U-Shape */}
                  {shapeKind === 'U' && (
                    <circle
                      cx={box.minX + dims.depth / 2}
                      cy={box.minY + dims.leftHeight}
                      r={2.4}
                      fill="#1d5fa8"
                      stroke="#fff"
                      strokeWidth={0.8}
                      className="cursor-ns-resize"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setDragState({ type: 'dim', target: 'leftHeight' });
                      }}
                    >
                      <title>Drag to resize left leg</title>
                    </circle>
                  )}
                </>
              )}
            </g>
          )}
        </svg>
      </div>

      {/* Compact Legend */}
      <div className="muted flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-brand" /> Exposed edge (click to toggle)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-slate-400" /> Wall edge
        </span>
        <span>Click corner = Square / Radius / Clipped / Mitered</span>
        <span>Drag sink = Reposition</span>
      </div>
    </div>
  );
}
