import type { CornerType, CounterGeometry, GeometryEdge, GeometryPoint } from './api';

export type ShapeKind = 'Rectangle' | 'L' | 'U' | 'Custom';

export interface TemplateDims {
  width: number;
  depth: number;
  leftHeight: number;
  rightHeight: number;
}

export const DEFAULT_DIMS: TemplateDims = {
  width: 96,
  depth: 25.5,
  leftHeight: 72,
  rightHeight: 72,
};

export const CORNER_ORDER: CornerType[] = ['Square', 'Radius', 'Clipped', 'Mitered'];

export function nextCornerType(current: CornerType): CornerType {
  const idx = CORNER_ORDER.indexOf(current);
  return CORNER_ORDER[(idx + 1) % CORNER_ORDER.length];
}

export function normalizeShapeKind(shapeType?: string | null): ShapeKind {
  switch ((shapeType ?? '').trim().toLowerCase()) {
    case 'l':
      return 'L';
    case 'u':
      return 'U';
    case 'custom':
    case 'freehand':
    case 'bumpout':
      return 'Custom';
    default:
      return 'Rectangle';
  }
}

export function clampDim(value: number, min = 12, max = 240): number {
  if (!Number.isFinite(value)) return min;
  return Math.round(Math.min(max, Math.max(min, value)) * 2) / 2;
}

export function buildTemplateGeometry(
  kind: ShapeKind,
  rawDims: TemplateDims,
  preserveFrom?: CounterGeometry,
): CounterGeometry {
  const depth = clampDim(rawDims.depth, 12, 60);
  const width = clampDim(rawDims.width, Math.max(24, depth * 2 + 12), 240);
  const rightHeight = clampDim(rawDims.rightHeight, depth + 12, 200);
  const leftHeight = clampDim(rawDims.leftHeight, depth + 12, 200);

  let points: Array<{ x: number; y: number }>;
  let defaultFinished: boolean[];

  if (kind === 'L') {
    points = [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: rightHeight },
      { x: width - depth, y: rightHeight },
      { x: width - depth, y: depth },
      { x: 0, y: depth },
    ];
    defaultFinished = [false, false, true, true, true, true];
  } else if (kind === 'U') {
    points = [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: rightHeight },
      { x: width - depth, y: rightHeight },
      { x: width - depth, y: depth },
      { x: depth, y: depth },
      { x: depth, y: leftHeight },
      { x: 0, y: leftHeight },
    ];
    defaultFinished = [false, false, true, true, true, true, true, false];
  } else {
    points = [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: depth },
      { x: 0, y: depth },
    ];
    defaultFinished = [false, false, true, false];
  }

  const keepSameTopology = preserveFrom && preserveFrom.vertices.length === points.length;

  const vertices: GeometryPoint[] = points.map((pt, i) => ({
    x: pt.x,
    y: pt.y,
    cornerType: keepSameTopology ? preserveFrom.vertices[i].cornerType : 'Square',
  }));

  const edges: GeometryEdge[] = defaultFinished.map((isFinished, i) => ({
    isFinished:
      keepSameTopology && preserveFrom.edges && i < preserveFrom.edges.length
        ? preserveFrom.edges[i].isFinished
        : isFinished,
  }));

  return { vertices, edges };
}

export function parseCounterGeometry(
  geometryJson?: string | null,
  shapeType?: string | null,
  depthInches?: number,
): CounterGeometry {
  if (geometryJson) {
    try {
      const parsed = JSON.parse(geometryJson) as Partial<CounterGeometry>;
      if (Array.isArray(parsed.vertices) && parsed.vertices.length >= 3) {
        const vertices: GeometryPoint[] = parsed.vertices.map((v) => ({
          x: Number(v.x) || 0,
          y: Number(v.y) || 0,
          cornerType: v.cornerType && CORNER_ORDER.includes(v.cornerType) ? v.cornerType : 'Square',
        }));
        const edges: GeometryEdge[] = vertices.map((_, i) => ({
          isFinished:
            Array.isArray(parsed.edges) && i < parsed.edges.length
              ? Boolean(parsed.edges[i]?.isFinished ?? true)
              : true,
        }));
        return { vertices, edges };
      }
    } catch {
      // Fallback to template defaults below
    }
  }

  const kind = normalizeShapeKind(shapeType);
  return buildTemplateGeometry(kind === 'Custom' ? 'Rectangle' : kind, {
    ...DEFAULT_DIMS,
    depth: depthInches && depthInches > 0 ? depthInches : DEFAULT_DIMS.depth,
  });
}

export function inferTemplateDims(
  kind: ShapeKind,
  geometry: CounterGeometry,
  fallbackDepth = DEFAULT_DIMS.depth,
): TemplateDims {
  const v = geometry.vertices;
  if (v.length < 3) return { ...DEFAULT_DIMS, depth: fallbackDepth };

  const xs = v.map((p) => p.x);
  const ys = v.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const width = Math.max(24, maxX - minX);

  if (kind === 'L' && v.length === 6) {
    const depth = clampDim(Math.abs(v[5].y - v[0].y) || fallbackDepth, 12, 60);
    const rightHeight = clampDim(maxY - minY, depth + 12, 200);
    return { width, depth, leftHeight: rightHeight, rightHeight };
  }

  if (kind === 'U' && v.length === 8) {
    const depth = clampDim(Math.abs(v[4].y - v[1].y) || fallbackDepth, 12, 60);
    const rightHeight = clampDim(Math.abs(v[2].y - v[1].y), depth + 12, 200);
    const leftHeight = clampDim(Math.abs(v[7].y - v[0].y), depth + 12, 200);
    return { width, depth, leftHeight, rightHeight };
  }

  const depth = clampDim(maxY - minY || fallbackDepth, 12, 60);
  return { width, depth, leftHeight: DEFAULT_DIMS.leftHeight, rightHeight: DEFAULT_DIMS.rightHeight };
}

export function splitEdgeAtMidpoint(geometry: CounterGeometry, edgeIndex: number): CounterGeometry {
  const n = geometry.vertices.length;
  const nextIndex = (edgeIndex + 1) % n;
  const a = geometry.vertices[edgeIndex];
  const b = geometry.vertices[nextIndex];
  const mid: GeometryPoint = {
    x: Math.round(((a.x + b.x) / 2) * 2) / 2,
    y: Math.round(((a.y + b.y) / 2) * 2) / 2,
    cornerType: 'Square',
  };

  const vertices = [...geometry.vertices];
  vertices.splice(edgeIndex + 1, 0, mid);

  const edgeFinished = geometry.edges?.[edgeIndex]?.isFinished ?? true;
  const edges = geometry.edges
    ? [...geometry.edges]
    : vertices.slice(0, -1).map(() => ({ isFinished: true }));
  edges.splice(edgeIndex + 1, 0, { isFinished: edgeFinished });

  return { vertices, edges };
}

export function edgeLengthInches(a: GeometryPoint, b: GeometryPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function classifyCorners(
  vertices: GeometryPoint[],
): Array<'outside' | 'inside' | 'collinear'> {
  const n = vertices.length;
  if (n < 3) return [];

  let signedDoubleArea = 0;
  for (let i = 0; i < n; i++) {
    const c = vertices[i];
    const next = vertices[(i + 1) % n];
    signedDoubleArea += c.x * next.y - next.x * c.y;
  }
  const orientation = Math.sign(signedDoubleArea) || 1;

  return vertices.map((curr, i) => {
    const prev = vertices[(i - 1 + n) % n];
    const next = vertices[(i + 1) % n];
    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const len1 = Math.hypot(dx1, dy1);
    const len2 = Math.hypot(dx2, dy2);
    if (len1 < 1e-4 || len2 < 1e-4) return 'collinear';

    const sinTheta = (dx1 * dy2 - dy1 * dx2) / (len1 * len2);
    if (Math.abs(sinTheta) < 1e-3) return 'collinear';
    return sinTheta * orientation > 0 ? 'outside' : 'inside';
  });
}

export function getBoundingBox(vertices: GeometryPoint[]) {
  if (vertices.length === 0) {
    return { minX: 0, minY: 0, maxX: 96, maxY: 36, width: 96, height: 36 };
  }
  const xs = vertices.map((v) => v.x);
  const ys = vertices.map((v) => v.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(12, maxX - minX),
    height: Math.max(12, maxY - minY),
  };
}

export function isPointInsidePolygon(x: number, y: number, vertices: GeometryPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const xi = vertices[i].x;
    const yi = vertices[i].y;
    const xj = vertices[j].x;
    const yj = vertices[j].y;

    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function findSafeSinkPosition(vertices: GeometryPoint[]): { x: number; y: number } {
  const box = getBoundingBox(vertices);
  const cx = Math.round(((box.minX + box.maxX) / 2) * 2) / 2;
  const cy = Math.round(((box.minY + box.maxY) / 2) * 2) / 2;
  if (isPointInsidePolygon(cx, cy, vertices)) return { x: cx, y: cy };

  // Scan top strip (ideal for U-shape & L-shape back counter runs)
  for (const ry of [0.18, 0.3, 0.5, 0.75]) {
    for (const rx of [0.5, 0.25, 0.75, 0.15, 0.85]) {
      const px = Math.round((box.minX + box.width * rx) * 2) / 2;
      const py = Math.round((box.minY + box.height * ry) * 2) / 2;
      if (isPointInsidePolygon(px, py, vertices)) return { x: px, y: py };
    }
  }
  return { x: cx, y: cy };
}
