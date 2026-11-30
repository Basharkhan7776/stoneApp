export type CornerType = 'Square' | 'Radius' | 'Clipped' | 'Mitered';

export interface GeometryPoint {
  x: number;
  y: number;
  cornerType: CornerType;
}

export interface GeometryEdge {
  isFinished: boolean;
}

export interface CounterGeometry {
  vertices: GeometryPoint[];
  edges?: GeometryEdge[];
}

export interface CounterShape {
  id?: number;
  jobId?: number;
  shapeType: string;
  geometryJson: string;
  depthInches: number;
}

export interface Sink {
  id: number;
  jobId: number;
  type: string;
  x: number;
  y: number;
  quantity: number;
}

export interface Job {
  id: number;
  customerName: string;
  material: string;
  edgeProfile: string;
  createdDate: string;
  shapes?: CounterShape[];
  sinks?: Sink[];
}

export type NewJob = Pick<Job, 'customerName' | 'material' | 'edgeProfile'>;
export type NewSink = Omit<Sink, 'id' | 'jobId'>;

export interface PriceLine {
  label: string;
  amount: number;
}

export interface GeometryMetrics {
  isValid: boolean;
  areaSqFt: number;
  finishedLinearFt: number;
  totalPerimeterFt: number;
  insideCornerCount: number;
  outsideCornerCount: number;
  radiusCornerCount: number;
  clippedCornerCount: number;
  miteredCornerCount: number;
  angledCornerCount: number;
  validationError?: string | null;
}

export interface PriceQuote {
  lines: PriceLine[];
  total: number;
  metrics?: GeometryMetrics | null;
  warnings?: string[] | null;
}

export interface PricingCatalog {
  materialsPerSqFt: Record<string, number>;
  edgeProfilesPerLinearFt: Record<string, number>;
  wasteFactorsByShape: Record<string, number>;
  sinkCutouts: Record<string, number>;
  insideCornerSeamRate: number;
  angledCornerRate: number;
  outsideCornerSurcharges: Record<string, number>;
}

export interface QuotePreviewRequest {
  material: string;
  edgeProfile: string;
  shape: CounterShape | null;
  sinks: Sink[];
}

async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    const reasons = problem?.errors ? Object.values(problem.errors).flat().join(' ') : '';
    throw new Error(reasons || `Request failed (${response.status})`);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return response.json();
}

export const getJobs = () => request<Job[]>('/api/jobs');
export const getJob = (id: number) => request<Job>(`/api/jobs/${id}`);
export const createJob = (job: NewJob) => request<Job>('/api/jobs', 'POST', job);
export const updateJob = (job: Pick<Job, 'id' | 'customerName' | 'material' | 'edgeProfile' | 'createdDate'>) =>
  request<Job>(`/api/jobs/${job.id}`, 'PUT', job);
export const deleteJob = (id: number) => request<void>(`/api/jobs/${id}`, 'DELETE');

export const getShape = (jobId: number) => request<CounterShape>(`/api/jobs/${jobId}/shape`);
export const upsertShape = (jobId: number, shape: CounterShape) =>
  request<CounterShape>(`/api/jobs/${jobId}/shape`, 'PUT', shape);

export const getSinks = (jobId: number) => request<Sink[]>(`/api/jobs/${jobId}/sinks`);
export const createSink = (jobId: number, sink: NewSink) =>
  request<Sink>(`/api/jobs/${jobId}/sinks`, 'POST', sink);
export const updateSink = (sink: Sink) => request<Sink>(`/api/sinks/${sink.id}`, 'PUT', sink);
export const deleteSink = (sinkId: number) => request<void>(`/api/sinks/${sinkId}`, 'DELETE');

export const quoteJob = (jobId: number) => request<PriceQuote>(`/api/jobs/${jobId}/quote`, 'POST');
export const previewQuote = (payload: QuotePreviewRequest) =>
  request<PriceQuote>('/api/quote/preview', 'POST', payload);
export const getPricingCatalog = () => request<PricingCatalog>('/api/pricing/catalog');
