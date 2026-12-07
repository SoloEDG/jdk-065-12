import { cross } from '../../../shared/geometry';
import type { Point } from '../../../shared/document';
import { catalog } from '../../tiles';
import type { FocusRef, Plan, ReworkJob, SeamRow, ViewState } from '../model/types';

export const SIZE = 800;
export const SCALE = 345;
export const ORIGIN = 400;
export const project = (p: { x: number; y: number }) => ({ x: ORIGIN + p.x * SCALE, y: ORIGIN + p.y * SCALE });
export const unproject = (px: number, py: number) => ({ x: (px - ORIGIN) / SCALE, y: (py - ORIGIN) / SCALE });

export type ReworkDrawModel = {
  job: ReworkJob;
  view: ViewState;
  focus: FocusRef | null;
  seams: SeamRow[];
  /** 当前回放步数（已执行步数） */
  step: number;
  plan: Plan;
  blockedFixtureId?: string;
};

const C = {
  bg: '#eef3f4',
  contextFill: '#dfe8eb',
  contextStroke: '#c4d2d9',
  region: '#276d78',
  ghostFill: 'rgba(120,140,150,0.10)',
  ghostStroke: '#8aa0ab',
  teal: '#197888',
  amber: '#b07d2b',
  red: '#c0392b',
  green: '#2e8b57',
  ink: '#1d3a47',
};

function pathPoly(ctx: CanvasRenderingContext2D, pts: Array<{ x: number; y: number }>) {
  ctx.beginPath();
  pts.forEach((p, i) => {
    const q = project(p);
    if (i === 0) ctx.moveTo(q.x, q.y);
    else ctx.lineTo(q.x, q.y);
  });
  ctx.closePath();
}

function haloText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, size = 11, align: CanvasTextAlign = 'center') {
  ctx.font = `600 ${size}px "IBM Plex Mono", ui-monospace, monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(248,250,251,0.92)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function arrow(ctx: CanvasRenderingContext2D, a: { x: number; y: number }, b: { x: number; y: number }, color: string) {
  const pa = project(a);
  const pb = project(b);
  const ang = Math.atan2(pb.y - pa.y, pb.x - pa.x);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2.4;
  ctx.setLineDash([7, 5]);
  ctx.beginPath();
  ctx.moveTo(pa.x, pa.y);
  ctx.lineTo(pb.x, pb.y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(pb.x, pb.y);
  ctx.lineTo(pb.x - 11 * Math.cos(ang - 0.42), pb.y - 11 * Math.sin(ang - 0.42));
  ctx.lineTo(pb.x - 11 * Math.cos(ang + 0.42), pb.y - 11 * Math.sin(ang + 0.42));
  ctx.closePath();
  ctx.fill();
}

function drawSupportGlyph(ctx: CanvasRenderingContext2D, at: { x: number; y: number }, code: string, active: boolean, upcomingStep?: number) {
  const p = project(at);
  ctx.save();
  ctx.globalAlpha = active ? 1 : 0.55;
  ctx.strokeStyle = C.amber;
  ctx.fillStyle = C.amber;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(p.x - 13, p.y + 13);
  ctx.lineTo(p.x, p.y - 13);
  ctx.lineTo(p.x + 13, p.y + 13);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(p.x - 17, p.y + 13);
  ctx.lineTo(p.x + 17, p.y + 13);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(p.x, p.y - 13, 3.2, 0, Math.PI * 2);
  ctx.fill();
  if (!active) ctx.setLineDash([4, 3]);
  haloText(ctx, active ? `撑 ${code}` : `待撑 ${code}${upcomingStep ? `·第${upcomingStep}步` : ''}`, p.x, p.y + 27, C.amber, 10);
  ctx.restore();
}

function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawFixture(ctx: CanvasRenderingContext2D, job: ReworkJob, fxId: string, view: ViewState, blocked: boolean) {
  const fx = job.fixtures.find(f => f.id === fxId)!;
  const p = project(fx.at);
  const a = project(fx.edge.a);
  const b = project(fx.edge.b);
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const released = view.releasedFixtures.includes(fx.id);
  const color = released ? C.green : fx.removable ? '#c2703d' : C.red;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(ang);
  if (blocked) {
    ctx.beginPath();
    ctx.arc(0, 0, 22 + 3 * Math.sin(Date.now() / 240), 0, Math.PI * 2);
    ctx.strokeStyle = C.red;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.fillStyle = color;
  ctx.strokeStyle = '#3a2a22';
  ctx.lineWidth = 1.2;
  roundedRectPath(ctx, -15, -9, 30, 18, 4);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-9, -9); ctx.lineTo(-9, 9);
  ctx.moveTo(9, -9); ctx.lineTo(9, 9);
  ctx.stroke();
  if (!fx.removable && !released) {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-5, 0); ctx.lineTo(5, 0);
    ctx.moveTo(0, -5); ctx.lineTo(0, 5);
    ctx.stroke();
  }
  ctx.restore();
  haloText(ctx, `${fx.code}${released ? '·已松脱' : fx.locked ? '·固定' : '·夹具'}`, p.x, p.y - 22, color, 10);
}

export function drawRework(ctx: CanvasRenderingContext2D, m: ReworkDrawModel) {
  const { job, view, focus, seams, step, plan } = m;
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, SIZE, SIZE);

  // 邻区上下文砖（保持不动）
  for (const t of job.contextTiles) {
    pathPoly(ctx, t.points);
    ctx.fillStyle = C.contextFill;
    ctx.fill();
    ctx.lineWidth = 0.7;
    ctx.strokeStyle = C.contextStroke;
    ctx.stroke();
  }

  // 被选区域底纹与外边界
  pathPoly(ctx, job.region.points);
  ctx.fillStyle = 'rgba(39,109,120,0.055)';
  ctx.fill();
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = C.region;
  ctx.stroke();

  // 外部抽出口节点
  for (const v of job.vacancies.filter(v => v.kind === 'mouth')) {
    const p = project(v.at);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = C.teal;
    ctx.lineWidth = 1.8;
    ctx.fillRect(-5, -5, 10, 10);
    ctx.strokeRect(-5, -5, 10, 10);
    ctx.restore();
    haloText(ctx, v.id.replace('MO-', '口'), p.x + 12, p.y - 10, C.teal, 9, 'left');
  }

  // 已拆砖：虚线幽灵
  for (const b of job.bricks) {
    if (!view.removed.includes(b.role)) continue;
    pathPoly(ctx, b.points);
    ctx.fillStyle = C.ghostFill;
    ctx.fill();
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = C.ghostStroke;
    ctx.stroke();
    ctx.setLineDash([]);
    haloText(ctx, `${b.code} 已回库`, project(b.center).x, project(b.center).y, '#7d929d', 10);
  }

  // 仍在位的实际砖
  for (const b of job.bricks) {
    if (view.removed.includes(b.role)) continue;
    pathPoly(ctx, b.points);
    ctx.fillStyle = catalog[b.kind].color;
    ctx.globalAlpha = 0.92;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(248,250,251,0.95)';
    ctx.stroke();
    haloText(ctx, b.code, project(b.center).x, project(b.center).y - (b.kind === 'broad' && b.role === 'C' ? 0 : 0), C.ink, 11);
    if (b.glued) {
      const p = project(b.center);
      ctx.fillStyle = '#b8860b';
      ctx.beginPath();
      ctx.arc(p.x - 20, p.y - 14, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 已装入的新组合槽位
  for (const slot of job.slots) {
    if (!view.installedSlots.includes(slot.slotId)) continue;
    pathPoly(ctx, slot.points);
    ctx.fillStyle = slot.slotId === 'P' ? 'rgba(39,109,120,0.82)' : 'rgba(176,125,43,0.85)';
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#123c47';
    ctx.stroke();
    const a = view.assignments[slot.slotId];
    haloText(ctx, `${slot.slotId} 新砖 ${a?.code ?? ''}`, project(slot.center).x, project(slot.center).y, '#ffffff', 12);
  }

  // 焦点砖唯一抽出路径
  if (focus?.kind === 'brick') {
    const b = job.byRole[focus.role];
    if (b.exitId.startsWith('cell:')) {
      const role = b.exitId.slice(5) as keyof typeof job.byRole;
      const target = job.byRole[role];
      const shared = b.edges.find(e => target.edges.some(f => f.key === e.key));
      if (shared) {
        const mid = { x: (shared.a.x + shared.b.x) / 2, y: (shared.a.y + shared.b.y) / 2 };
        arrow(ctx, b.center, mid, C.teal);
        arrow(ctx, mid, target.center, C.teal);
      }
    } else {
      const v = job.vacancies.find(x => x.id === b.exitId);
      if (v) arrow(ctx, b.center, v.at, C.teal);
    }
  }

  // 支撑（在位 + 待到位）
  for (const br of job.bridges) {
    if (view.activeSupports.includes(br.id)) drawSupportGlyph(ctx, br.at, br.code, true);
  }
  const upcomingSupport = new Set(
    plan.steps.filter((st, i) => st.type === 'support' && i >= step && !view.activeSupports.includes(st.bridgeId!)).map(st => st.bridgeId!),
  );
  for (const br of job.bridges) {
    if (upcomingSupport.has(br.id)) {
      const st = plan.steps.find(s => s.type === 'support' && s.bridgeId === br.id && s.n > step);
      drawSupportGlyph(ctx, br.at, br.code, false, st?.n);
    }
  }

  // 夹具
  for (const fx of job.fixtures) drawFixture(ctx, job, fx.id, view, m.blockedFixtureId === fx.id);

  // 焦点边接缝高亮
  const seamColor: Record<string, string> = {
    'intact-glued': '#b8860b', intact: '#203c51', 'outer-held': C.region,
    'context-kept': '#7a8c96', 'opened-vacancy': C.red, 'new-seam': C.green, 'removed-ghost': '#9aaab3',
  };
  if (focus) {
    for (const row of seams) {
      const pa = project(row.a);
      const pb = project(row.b);
      ctx.strokeStyle = seamColor[row.status] ?? C.ink;
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      const mx = (pa.x + pb.x) / 2;
      const my = (pa.y + pb.y) / 2;
      haloText(ctx, `e${row.edgeIndex}`, mx, my - 8, seamColor[row.status] ?? C.ink, 9);
    }
    // 焦点外轮廓
    const pts = focus.kind === 'brick' ? job.byRole[focus.role].points : job.slots.find(s => s.slotId === focus.slotId)!.points;
    pathPoly(ctx, pts);
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#0e2f3a';
    ctx.stroke();
  }
}

function pointInTri(points: [Point, Point, Point], p: Point) {
  const [a, b, c] = points;
  const d = [cross(a, b, p), cross(b, c, p), cross(c, a, p)];
  return d.every(n => n >= -1e-6) || d.every(n => n <= 1e-6);
}

/** 画布坐标（像素）→ 世界坐标后的拾取；按现场可见性决定优先级 */
export function pickFocus(job: ReworkJob, px: number, py: number, view?: ViewState): FocusRef | null {
  const p = unproject(px, py);
  const removed = new Set(view?.removed ?? []);
  // 1) 仍在位的实际砖
  for (const b of job.bricks) {
    if (!removed.has(b.role) && pointInTri(b.points, p)) return { kind: 'brick', role: b.role };
  }
  // 2) 已装入的新组合槽
  for (const slot of job.slots) {
    if (view?.installedSlots.includes(slot.slotId) && pointInTri(slot.points, p)) return { kind: 'slot', slotId: slot.slotId };
  }
  // 3) 已拆砖的幽灵位（回看旧缝）
  for (const b of job.bricks) {
    if (removed.has(b.role) && pointInTri(b.points, p)) return { kind: 'brick', role: b.role };
  }
  // 4) 尚未装入的目标槽（预检新接缝）
  for (const slot of job.slots) {
    if (!view?.installedSlots.includes(slot.slotId) && pointInTri(slot.points, p)) return { kind: 'slot', slotId: slot.slotId };
  }
  return null;
}
