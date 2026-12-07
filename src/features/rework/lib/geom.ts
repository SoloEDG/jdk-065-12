import type { Kind, Point } from '../../../shared/document';
import { cross, length, pointKey } from '../../../shared/geometry';
import type { EdgeRef, ShapeSig } from '../model/types';

export const ROUND = 4;

export function shapeOf(kind: Kind, points: [Point, Point, Point]): ShapeSig {
  const long = Math.max(length(points[0], points[1]), length(points[1], points[2]), length(points[2], points[0]));
  const lr = Math.round(long * 10 ** ROUND) / 10 ** ROUND;
  return { kind, long: lr, key: `${kind}:${lr.toFixed(ROUND)}` };
}

export function edgeRefs(points: [Point, Point, Point]): EdgeRef[] {
  return points.map((a, i) => {
    const b = points[(i + 1) % 3];
    return { index: i, a, b, length: length(a, b), key: [pointKey(a), pointKey(b)].sort().join('|') };
  });
}

export const edgeKeyOf = (a: Point, b: Point) => [pointKey(a), pointKey(b)].sort().join('|');

export function edgeKeys(points: [Point, Point, Point]): Set<string> {
  return new Set(edgeRefs(points).map(e => e.key));
}

export function centroid(points: [Point, Point, Point]): Point {
  return { x: (points[0].x + points[1].x + points[2].x) / 3, y: (points[0].y + points[1].y + points[2].y) / 3 };
}

export function midpoint(e: EdgeRef): Point {
  return { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
}

export function dist(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** 外口节点：边中点沿“重心→边中点”方向外推，保证朝三角形外侧 */
export function mouthPoint(points: [Point, Point, Point], edge: EdgeRef, offset = 0.16): Point {
  const c = centroid(points);
  const m = midpoint(edge);
  const d = dist(c, m) || 1;
  return { x: m.x + ((m.x - c.x) / d) * offset, y: m.y + ((m.y - c.y) / d) * offset };
}

/** 判断边是否落在根区域的某条边上（允许是长边的一段），返回根边序号 */
export function rootEdgeIndex(edge: EdgeRef, rootPoints: [Point, Point, Point]): number {
  const EPS = 1e-6; // 世界单位容差，吸收浮点投影的 1-ULP 误差
  for (let i = 0; i < 3; i++) {
    const ra = rootPoints[i];
    const rb = rootPoints[(i + 1) % 3];
    if (Math.abs(cross(ra, rb, edge.a)) > 1e-5 || Math.abs(cross(ra, rb, edge.b)) > 1e-5) continue;
    const size = length(ra, rb);
    const dx = (rb.x - ra.x) / size;
    const dy = (rb.y - ra.y) / size;
    const ta = (edge.a.x - ra.x) * dx + (edge.a.y - ra.y) * dy;
    const tb = (edge.b.x - ra.x) * dx + (edge.b.y - ra.y) * dy;
    const lo = Math.min(ta, tb);
    const hi = Math.max(ta, tb);
    if (lo >= -EPS && hi <= size + EPS && hi - lo > EPS) return i;
  }
  return -1;
}

/** 两条边是否共线且同键（用于共享边匹配） */
export function sameEdge(a: EdgeRef, b: EdgeRef) {
  return a.key === b.key;
}

export function formatPoint(p: Point) {
  return `(${p.x.toFixed(3)}, ${p.y.toFixed(3)})`;
}

export const SHAPE_LABEL: Record<Kind, string> = {
  slender: '锐角黄金砖（36/72/72）',
  broad: '钝角黄金砖（108/36/36）',
};
