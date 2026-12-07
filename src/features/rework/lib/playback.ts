import { cross, length } from '../../../shared/geometry';
import type {
  FocusRef, Plan, PlanStep, ReworkJob, RoleId, SeamRow, SeamStatus, ViewState,
} from '../model/types';
import { applyAction, initialView, type RawAction } from './planner';

export function stepToAction(st: PlanStep): RawAction {
  switch (st.type) {
    case 'support': return { type: 'support', bridgeId: st.bridgeId! };
    case 'unsupport': return { type: 'unsupport', bridgeId: st.bridgeId! };
    case 'debond': return { type: 'debond', role: st.brickRole! };
    case 'releaseFixture': return { type: 'releaseFixture', fixtureId: st.fixtureId! };
    case 'remove': return { type: 'remove', role: st.brickRole! };
    case 'install': return { type: 'install', slotId: st.slotId!, itemUid: st.itemUid! };
  }
}

/** 回放计划前 upto 步（upto=0 为初始现场） */
export function replayView(job: ReworkJob, plan: Plan, upto: number): ViewState {
  let s = initialView(job);
  for (const st of plan.steps.slice(0, Math.max(0, Math.min(upto, plan.steps.length)))) {
    s = applyAction(job, s, stepToAction(st));
  }
  return s;
}

function overlapLen(
  a: { x: number; y: number }, b: { x: number; y: number },
  c: { x: number; y: number }, d: { x: number; y: number },
): number {
  if (Math.abs(cross(a, b, c)) > 1e-6 || Math.abs(cross(a, b, d)) > 1e-6) return 0;
  const size = length(a, b);
  if (size < 1e-9) return 0;
  const dx = (b.x - a.x) / size;
  const dy = (b.y - a.y) / size;
  const lo = Math.min((c.x - a.x) * dx + (c.y - a.y) * dy, (d.x - a.x) * dx + (d.y - a.y) * dy);
  const hi = Math.max((c.x - a.x) * dx + (c.y - a.y) * dy, (d.x - a.x) * dx + (d.y - a.y) * dy);
  return Math.max(0, Math.min(size, hi) - Math.max(0, lo));
}

const STATUS_LABEL: Record<SeamStatus, string> = {
  'intact-glued': '共缝完好 · 胶接',
  intact: '共缝完好',
  'outer-held': '区域外边界 · 保持',
  'context-kept': '邻区接缝 · 保留不动',
  'opened-vacancy': '接缝已开 · 空位',
  'new-seam': '新组合接缝 · 已就位',
  'removed-ghost': '原砖已拆 · 旧缝复核',
};

/** 计算某焦点（实际砖或目标槽）在当前回放步的周围接缝清单 */
export function inspectSeams(job: ReworkJob, focus: FocusRef, view: ViewState): SeamRow[] {
  const roleByTile = new Map(job.bricks.map(b => [b.tileId, b.role]));
  const focusEdges = focus.kind === 'brick'
    ? job.byRole[focus.role].edges
    : job.slots.find(s => s.slotId === focus.slotId)!.edges;
  const focusTileId = focus.kind === 'brick' ? job.byRole[focus.role].tileId : null;
  const focusCode = focus.kind === 'brick' ? job.byRole[focus.role].code : `${focus.slotId} 槽`;

  return focusEdges.map(e => {
    const covers: Array<{ tileId: string; code: string; role?: RoleId; len: number; job: boolean }> = [];
    for (const t of job.allTiles) {
      if (focusTileId && t.id === focusTileId) continue;
      for (const te of t.points.map((p, i) => ({ a: p, b: t.points[(i + 1) % 3] }))) {
        const ov = overlapLen(e.a, e.b, te.a, te.b);
        if (ov > 1e-4) {
          const role = roleByTile.get(t.id);
          covers.push({ tileId: t.id, code: role ? job.byRole[role].code : `邻区 ${t.id}`, role, len: ov, job: !!role });
        }
      }
    }
    covers.sort((x, y) => y.len - x.len);
    const top = covers.slice(0, 3);
    const counterpart = top.length ? top.map(c => `${c.code}${c.len < e.length - 1e-3 ? `（段 ${c.len.toFixed(3)}）` : ''}`).join('；') : '外部 / 无邻砖';

    const fixtureNotes = job.fixtures
      .filter(fx => overlapLen(fx.edge.a, fx.edge.b, e.a, e.b) > 1e-4 || Math.hypot(fx.at.x - (e.a.x + e.b.x) / 2, fx.at.y - (e.a.y + e.b.y) / 2) < 0.03)
      .map(fx => `${fx.code} ${fx.name}：${view.releasedFixtures.includes(fx.id) ? '已松脱' : fx.removable ? '夹持中' : '固定不可拆'}`);

    let status: SeamStatus = 'intact';
    let note = `边长 ${e.length.toFixed(4)}（世界单位）；焦点 ${focusCode} 的 e${e.index} 边。`;

    if (focus.kind === 'brick') {
      const role = focus.role;
      const gone = view.removed.includes(role);
      const jobCovers = covers.filter(c => c.job);
      const removedCovers = jobCovers.filter(c => c.role && view.removed.includes(c.role));
      const gluedCover = jobCovers.some(c => c.role && job.byRole[c.role].glued);
      if (gone) {
        status = 'removed-ghost';
        note += ` 该砖已拆出回库，此边作为原接缝位置复核；终态由新组合槽位恢复边界。`;
      } else if (removedCovers.length) {
        status = 'opened-vacancy';
        note += ` 对侧 ${removedCovers.map(c => c.code).join('、')} 已拆，接缝敞开，可检查缝口与抽取方向。`;
      } else if (jobCovers.length) {
        status = job.byRole[role].glued || gluedCover ? 'intact-glued' : 'intact';
        note += job.byRole[role].glued || gluedCover ? ' 档案记录该砖/邻砖已胶接，拆出前须解胶。' : ' 共边吻合，砖缝完好。';
      } else if (covers.length) {
        status = 'context-kept';
        note += ' 对侧为选区外邻区砖，本次返工保留不动，接缝只检查不拆。';
      } else {
        status = 'outer-held';
        note += ' 位于被选区域外边界，新组合终态必须沿此边保持原外边界。';
      }
    } else {
      const slot = job.slots.find(s => s.slotId === focus.slotId)!;
      const installed = view.installedSlots.includes(focus.slotId);
      const other = job.slots.find(s => s.slotId !== focus.slotId)!;
      const sharesOther = other.edges.some(oe => overlapLen(oe.a, oe.b, e.a, e.b) > 1e-4);
      if (installed) {
        status = 'new-seam';
        note += ' 该槽已装入匹配整砖，此边为新接缝，需逐段核验贴合与刻线方向。';
        if (sharesOther && view.installedSlots.includes(other.slotId)) note += ` 与 ${other.label} 共缝已闭合。`;
      } else {
        const oldCovers = covers.filter(c => c.job);
        const gone = oldCovers.length > 0 && oldCovers.every(c => c.role && view.removed.includes(c.role));
        status = gone ? 'opened-vacancy' : 'intact';
        note += ` 目标槽 ${slot.tileId} 尚未装入；当前此边由旧砖 ${oldCovers.map(c => c.code).join('、') || '—'} 占据/构成。`;
      }
    }
    if (fixtureNotes.length) note += ` 夹具关联：${fixtureNotes.join('；')}。`;
    return { edgeIndex: e.index, length: e.length, a: e.a, b: e.b, counterpart, status, statusLabel: STATUS_LABEL[status], note };
  });
}
