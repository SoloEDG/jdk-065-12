import { catalog } from '../../tiles';
import { rootEdgeIndex } from './geom';
import type {
  Obstruction, Plan, PlanMetrics, PlanStep, ReworkJob, RoleId, StrategyId, ViewState,
} from '../model/types';

/* ================= 状态 ================= */

export function initialView(job: ReworkJob): ViewState {
  return {
    removed: [],
    debonded: [],
    releasedFixtures: [],
    activeSupports: [],
    installedSlots: [],
    assignments: { P: null, Q: null },
    pool: job.stock.map(i => ({ ...i })),
  };
}

function clone(s: ViewState): ViewState {
  return {
    ...s,
    removed: [...s.removed],
    debonded: [...s.debonded],
    releasedFixtures: [...s.releasedFixtures],
    activeSupports: [...s.activeSupports],
    installedSlots: [...s.installedSlots],
    assignments: { P: s.assignments.P ? { ...s.assignments.P } : null, Q: s.assignments.Q ? { ...s.assignments.Q } : null },
    pool: s.pool.map(i => ({ ...i })),
  };
}

/* ================= 动作 ================= */

export type RawAction =
  | { type: 'support'; bridgeId: string }
  | { type: 'unsupport'; bridgeId: string }
  | { type: 'debond'; role: RoleId }
  | { type: 'releaseFixture'; fixtureId: string }
  | { type: 'remove'; role: RoleId }
  | { type: 'install'; slotId: 'P' | 'Q'; itemUid: string };

export function applyAction(job: ReworkJob, s: ViewState, a: RawAction): ViewState {
  const n = clone(s);
  switch (a.type) {
    case 'support': n.activeSupports.push(a.bridgeId); break;
    case 'unsupport': n.activeSupports = n.activeSupports.filter(x => x !== a.bridgeId); break;
    case 'debond': n.debonded.push(a.role); break;
    case 'releaseFixture': n.releasedFixtures.push(a.fixtureId); break;
    case 'remove': {
      n.removed.push(a.role);
      const b = job.byRole[a.role];
      n.pool.push({
        uid: `RET:${a.role}`, code: `${b.serial}·替下整砖`, shape: b.shape, origin: 'job-returned',
        note: `本工单拆出的 ${b.code} 整砖，完整无缺，已重新入库`,
      });
      break;
    }
    case 'install': {
      const idx = n.pool.findIndex(i => i.uid === a.itemUid);
      const item = n.pool[idx];
      if (item) {
        n.pool.splice(idx, 1);
        n.installedSlots.push(a.slotId);
        n.assignments[a.slotId] = { uid: item.uid, code: item.code };
      }
      break;
    }
  }
  return n;
}

/* ================= 闸门 ================= */

function gripReachable(job: ReworkJob, s: ViewState, role: RoleId, edgeIndex: number): boolean {
  const b = job.byRole[role];
  const e = b.edges[edgeIndex];
  if (rootEdgeIndex(e, job.region.points) >= 0) return true;
  const other = job.bricks.find(o => o.role !== role && o.edges.some(f => f.key === e.key));
  if (other) return s.removed.includes(other.role);
  return false;
}

function exitOpen(job: ReworkJob, s: ViewState, role: RoleId): boolean {
  const id = job.byRole[role].exitId;
  if (id.startsWith('cell:')) return s.removed.includes(id.slice(5) as RoleId);
  return true;
}

type Failure = Omit<Obstruction, 'stepIndex'>;

function removeFailure(job: ReworkJob, s: ViewState, role: RoleId): Failure | null {
  const b = job.byRole[role];
  if (s.removed.includes(role)) {
    return { kind: 'unknown', title: '砖已拆出', entity: b.code, location: b.tileId, reason: '重复拆除。', evidence: [], remedy: '刷新工单状态。' };
  }
  const cutting = job.bridges.filter(br => br.bridge === role && !s.removed.includes(br.carried) && !s.activeSupports.includes(br.id));
  if (cutting.length) {
    const br = cutting[0];
    return {
      kind: 'support-bridge-cut',
      title: '拆除将切断支撑桥，临时支撑未到位',
      entity: `${br.code} ${br.id}：${b.code}（${b.tileId}）→ ${job.byRole[br.carried].code}（${job.byRole[br.carried].tileId}）`,
      location: `共缝中点 (${br.at.x.toFixed(3)}, ${br.at.y.toFixed(3)})`,
      reason: `${br.label}。此时拆除 ${b.code}，被承托的 ${job.byRole[br.carried].code} 仍在原位，支撑 ${br.id} 尚未到位，拆到一半会切断支撑桥。`,
      evidence: ['支撑桥关系已在现场档案标注', `临时支撑 ${br.id} 不在已到位清单`, `已拆砖：${s.removed.length ? s.removed.join('、') : '无'}`],
      remedy: `先在 (${br.at.x.toFixed(3)}, ${br.at.y.toFixed(3)}) 安装临时支撑 ${br.id} 并验收，再拆 ${b.code}；或调整顺序先完成被承托侧子区。`,
      attempted: `拆除 ${b.code}（${b.serial}）`,
    };
  }
  const fx = job.fixtures.find(f => f.blocks.type === 'remove' && f.blocks.ref === role && !s.releasedFixtures.includes(f.id));
  if (fx) {
    if (!fx.removable) {
      return {
        kind: 'fixture-block', title: '固定夹具封挡砖的唯一抽出通道',
        entity: `${fx.code} ${fx.name}`, location: `(${fx.at.x.toFixed(3)}, ${fx.at.y.toFixed(3)})`,
        reason: `${fx.id} 为不可松脱的固定夹具，封挡 ${b.code} 经 ${b.exitId} 的唯一抽出路径。`,
        evidence: ['fixture.removable=false', `指定抽出口：${b.exitId}`],
        remedy: '联系夹具权属方拆除或移位该固定夹具并复验，再继续拆除。',
        attempted: `拆除 ${b.code}`,
      };
    }
    const prereq = fx.releaseAfter;
    if (prereq && !s.removed.includes(prereq)) {
      return {
        kind: 'fixture-block', title: '夹具尚被覆盖砖遮挡，无法松脱',
        entity: `${fx.code} ${fx.name}`, location: `(${fx.at.x.toFixed(3)}, ${fx.at.y.toFixed(3)})`,
        reason: `${fx.id} 的松脱部位被 ${job.byRole[prereq].code} 遮挡，需先拆除覆盖砖。`,
        evidence: [`releaseAfter=${prereq}，该砖当前未拆`],
        remedy: `先拆 ${job.byRole[prereq].code}，再松脱 ${fx.code}。`,
        attempted: `拆除 ${b.code}`,
      };
    }
    return {
      kind: 'fixture-block', title: '夹具仍处于夹持状态',
      entity: `${fx.code} ${fx.name}`, location: `(${fx.at.x.toFixed(3)}, ${fx.at.y.toFixed(3)})`,
      reason: `${fx.id} 尚未松脱，${b.code} 的抽出通道被封挡。`, evidence: [`releasedFixtures 不含 ${fx.id}`],
      remedy: `先执行「松脱 ${fx.name}」。`, attempted: `拆除 ${b.code}`,
    };
  }
  if (!exitOpen(job, s, role)) {
    const cellRole = b.exitId.slice(5) as RoleId;
    return {
      kind: 'exit-occupied', title: '唯一抽出口仍是未拆砖的单元空位',
      entity: `${b.code} 的指定抽出口 ${b.exitId}`,
      location: `空位 ${b.exitId} · ${job.byRole[cellRole]?.code ?? cellRole} 仍在位`,
      reason: `档案记录 ${b.code} 只能从 ${b.exitId} 抽出；该空位由 ${job.byRole[cellRole]?.code ?? cellRole} 占据，尚未拆出。`,
      evidence: [`exitId=${b.exitId}`, `已拆砖：${s.removed.join('、') || '无'}`],
      remedy: `先按序列拆出 ${job.byRole[cellRole]?.code ?? cellRole}，腾出该空位。`,
      attempted: `拆除 ${b.code}`,
    };
  }
  const reachable = b.grips.filter(i => gripReachable(job, s, role, i));
  if (reachable.length === 0) {
    return {
      kind: 'grip-missing', title: '记录的可抓取边当前均不可达',
      entity: `${b.code}（${b.serial}）`, location: `可抓取边索引 ${b.grips.join('、')}`,
      reason: '所有登记的抓取边都邻接未拆砖或不可达作业面，吸盘/夹爪无着力点。',
      evidence: [`grips=[${b.grips.join(',')}]`], remedy: '先拆除邻接砖打开抓取边，或在工单补记可抓取边。',
      attempted: `拆除 ${b.code}`,
    };
  }
  if (b.glued && !s.debonded.includes(role)) {
    return {
      kind: 'glue-unreleased', title: '砖仍胶接，未执行解胶',
      entity: `${b.code}（${b.serial}）`, location: `砖 ${b.tileId} 周边胶缝`,
      reason: `${b.code} 记录为已胶接，直接抽拆会崩边或切断邻缝；必须先沿可抓取边方向解胶。`,
      evidence: ['glued=true', 'debonded 不含该砖'], remedy: '先执行解胶工序并检查胶缝。',
      attempted: `拆除 ${b.code}`,
    };
  }
  return null;
}

function installFailure(job: ReworkJob, s: ViewState, slotId: 'P' | 'Q'): Failure | null {
  const slot = job.slots.find(x => x.slotId === slotId)!;
  if (s.installedSlots.includes(slotId)) return { kind: 'unknown', title: '槽位已装', entity: slot.label, location: slot.tileId, reason: '重复装入。', evidence: [], remedy: '' };
  const notCleared = slot.covers.filter(r => !s.removed.includes(r));
  if (notCleared.length) {
    return {
      kind: 'exit-occupied', title: '目标槽位未清空', entity: `${slot.slotId} 槽（${slot.tileId}）`,
      location: `仍占槽砖：${notCleared.map(r => job.byRole[r].code).join('、')}`,
      reason: `新组合 ${slot.label} 的几何范围覆盖 ${slot.covers.join('、')}，这些现装整砖必须全部替下。`,
      evidence: [`covers=[${slot.covers.join(',')}]`, `未拆：${notCleared.join('、')}`], remedy: '先完成覆盖砖的拆出序列。',
      attempted: `装入 ${slot.label}`,
    };
  }
  const fx = job.fixtures.find(f => f.blocks.type === 'install' && f.blocks.ref === slotId && !s.releasedFixtures.includes(f.id));
  if (fx) {
    if (!fx.removable) {
      return {
        kind: 'fixture-block', title: '固定夹具挡住新长砖的装入通道',
        entity: `${fx.code} ${fx.name}`, location: `(${fx.at.x.toFixed(3)}, ${fx.at.y.toFixed(3)}) · ${slot.tileId} 槽边`,
        reason: `${fx.id} 是不可松脱的固定夹具，占据 ${slot.label}（${slot.shape.kind}，长边 ${slot.shape.long.toFixed(3)}）的唯一装入走廊；覆盖砖 ${fx.releaseAfter ? job.byRole[fx.releaseAfter].code : ''} 拆出后夹具虽暴露，仍无合法松脱动作。`,
        evidence: ['fixture.removable=false（现场工况：固定夹具）', `目标槽 ${slotId} 的唯一通道被 ${fx.id} 封挡`, '穷举全部合法动作序列后无终态路径'],
        remedy: `暂停本工单：由夹具权属方拆除/移位 ${fx.code} 并复验边框与接缝；或变更终态，把 ${slot.tileId} 一级整块改回二级三片组合后重新排程，签认前不得装入长砖。`,
        attempted: `装入 ${slot.label}`,
      };
    }
    const prereq = fx.releaseAfter;
    if (prereq && !s.removed.includes(prereq)) {
      return {
        kind: 'fixture-block', title: '装入通道夹具尚未松脱', entity: `${fx.code} ${fx.name}`,
        location: `(${fx.at.x.toFixed(3)}, ${fx.at.y.toFixed(3)})`,
        reason: `${fx.id} 需在覆盖砖 ${job.byRole[prereq].code} 拆出后才能松脱。`, evidence: [`releaseAfter=${prereq}`],
        remedy: `先拆 ${job.byRole[prereq].code}，再松脱夹具。`, attempted: `装入 ${slot.label}`,
      };
    }
    return {
      kind: 'fixture-block', title: '夹具未松脱，装入通道被占', entity: `${fx.code} ${fx.name}`,
      location: `(${fx.at.x.toFixed(3)}, ${fx.at.y.toFixed(3)})`, reason: `${fx.id} 仍处于夹持状态。`,
      evidence: [`releasedFixtures 不含 ${fx.id}`], remedy: `先松脱 ${fx.code}。`, attempted: `装入 ${slot.label}`,
    };
  }
  const match = s.pool.find(i => i.shape.key === slot.shape.key);
  if (!match) {
    const shapes = [...new Set(s.pool.map(i => `${i.shape.kind}@${i.shape.long.toFixed(3)}`))];
    return {
      kind: 'inventory-shortage', title: '固定库存中没有匹配形状的已归还整砖',
      entity: `目标槽 ${slotId} 需要 ${slot.shape.kind} 砖（长边 ${slot.shape.long.toFixed(4)}，签名 ${slot.shape.key}）`,
      location: `槽位 ${slot.tileId}（${slot.label}）`,
      reason: '工单规则：只能借用库存里实际已归还的整砖；替下的整砖虽已重新入库，但形状与该槽不匹配，不能替代。',
      evidence: [
        `库存/已归还池现有形状：${shapes.length ? shapes.join('、') : '空'}`,
        `作业中替下并回库：${s.pool.filter(i => i.origin === 'job-returned').map(i => i.code).join('、') || '无'}`,
        `需要签名：${slot.shape.key}`,
      ],
      remedy: `调拨一块 ${slot.shape.kind} / 长边 ${slot.shape.long.toFixed(3)} 的“实际已归还”整砖入库并登记料号；或改用库存现有形状可拼合的终态组合。未登记砖不得进入本工单。`,
      attempted: `装入 ${slot.label}`,
    };
  }
  return null;
}

export function checkAction(job: ReworkJob, s: ViewState, a: RawAction): Failure | null {
  switch (a.type) {
    case 'support': {
      const br = job.bridges.find(x => x.id === a.bridgeId)!;
      if (s.activeSupports.includes(br.id)) return { kind: 'unknown', title: '支撑已在位', entity: br.code, location: '', reason: '', evidence: [], remedy: '' };
      if (s.activeSupports.length >= job.supportUnits)
        return { kind: 'support-capacity', title: '临时支撑套数不足', entity: `${br.code}`, location: `支撑位 (${br.at.x.toFixed(3)},${br.at.y.toFixed(3)})`, reason: `现场只有 ${job.supportUnits} 套临时支撑且全部在位。`, evidence: [`active=${s.activeSupports.join(',')}`], remedy: '先拆除已不受力的支撑或增调支撑。' };
      return null;
    }
    case 'unsupport':
      return s.activeSupports.includes(a.bridgeId) ? null : { kind: 'unknown', title: '支撑未在位', entity: a.bridgeId, location: '', reason: '', evidence: [], remedy: '' };
    case 'debond': {
      const b = job.byRole[a.role];
      if (!b.glued || s.debonded.includes(a.role)) return { kind: 'unknown', title: '无需解胶', entity: b.code, location: '', reason: '', evidence: [], remedy: '' };
      if (!b.grips.some(i => gripReachable(job, s, a.role, i)))
        return { kind: 'grip-missing', title: '无解胶作业面', entity: b.code, location: `抓取边 ${b.grips.join(',')}`, reason: '登记抓取边不可达，无法下铲。', evidence: [], remedy: '先打开邻接空位。' };
      return null;
    }
    case 'releaseFixture': {
      const fx = job.fixtures.find(f => f.id === a.fixtureId)!;
      if (s.releasedFixtures.includes(fx.id)) return { kind: 'unknown', title: '夹具已松脱', entity: fx.code, location: '', reason: '', evidence: [], remedy: '' };
      if (!fx.removable) return { kind: 'fixture-block', title: '固定夹具不可松脱', entity: `${fx.code} ${fx.name}`, location: `(${fx.at.x.toFixed(3)},${fx.at.y.toFixed(3)})`, reason: '该夹具为锚固固定件。', evidence: [], remedy: '需权属方拆除。' };
      if (fx.releaseAfter && !s.removed.includes(fx.releaseAfter))
        return { kind: 'fixture-block', title: '夹具被覆盖砖遮挡', entity: fx.code, location: '', reason: `需先拆 ${job.byRole[fx.releaseAfter].code}。`, evidence: [], remedy: '调整拆除顺序。' };
      return null;
    }
    case 'remove':
      return removeFailure(job, s, a.role);
    case 'install':
      return installFailure(job, s, a.slotId);
  }
}

/* ================= 步骤描述 ================= */

export function toStep(job: ReworkJob, n: number, a: RawAction, s: ViewState): PlanStep {
  switch (a.type) {
    case 'support': {
      const br = job.bridges.find(x => x.id === a.bridgeId)!;
      return { n, type: 'support', title: `临时支撑到位 · ${br.code}`, detail: `${br.label}。支撑点 (${br.at.x.toFixed(3)}, ${br.at.y.toFixed(3)})；必须在拆除 ${job.byRole[br.bridge].code} 之前验收就位。`, durationMin: 8, bridgeId: br.id, at: br.at, gate: `安全闸门：${br.id} 先于 ${job.byRole[br.bridge].code} 拆除` };
    }
    case 'unsupport': {
      const br = job.bridges.find(x => x.id === a.bridgeId)!;
      return { n, type: 'unsupport', title: `撤除临时支撑 · ${br.code}`, detail: `被承托砖 ${job.byRole[br.carried].code} 已拆出，桥承解除，撤撑回收并检查周边接缝。`, durationMin: 3, bridgeId: br.id, at: br.at };
    }
    case 'debond': {
      const b = job.byRole[a.role];
      return { n, type: 'debond', title: `解胶 · ${b.code}（${b.serial}）`, detail: `${catalog[b.kind].name}，记录为已胶接；沿登记可抓取边 [${b.grips.join('、')}] 铲胶，逐段检查胶缝与邻砖。`, durationMin: 6, brickRole: b.role, at: b.center, gate: '胶接砖拆出前必须完成解胶' };
    }
    case 'releaseFixture': {
      const fx = job.fixtures.find(f => f.id === a.fixtureId)!;
      return { n, type: 'releaseFixture', title: `松脱夹具 · ${fx.code} ${fx.name}`, detail: `位置 (${fx.at.x.toFixed(3)}, ${fx.at.y.toFixed(3)})${fx.releaseAfter ? `；覆盖砖 ${job.byRole[fx.releaseAfter].code} 已拆，松脱面可达` : ''}。松脱后检查钳口与接缝。`, durationMin: 4, fixtureId: fx.id, at: fx.at, gate: fx.releaseAfter ? `前置：${job.byRole[fx.releaseAfter].code} 已拆` : undefined };
    }
    case 'remove': {
      const b = job.byRole[a.role];
      return {
        n, type: 'remove', title: `拆出整砖 · ${b.code}`, detail: `${catalog[b.kind].name}（几何 ${b.tileId}，长边 ${b.shape.long.toFixed(3)}）经指定空位 ${b.exitId} 抽出；${b.glued ? '已解胶；' : '未胶接；'}抓取边 [${b.grips.join('、')}] 可达。替下整砖回库。`,
        durationMin: 5 + Math.round(b.shape.long * 6), brickRole: b.role, at: b.center,
        gate: `抽出口 ${b.exitId} 畅通 · 抓取边可达${b.glued ? ' · 胶缝已解' : ''}`,
      };
    }
    case 'install': {
      const slot = job.slots.find(x => x.slotId === a.slotId)!;
      const item = s.pool.find(i => i.uid === a.itemUid);
      return {
        n, type: 'install', title: `装入新组合 · ${slot.slotId} 槽`, detail: `${slot.label}；借用库存砖 ${item?.code ?? a.itemUid}（签名 ${slot.shape.key}，来源：${item?.origin === 'job-returned' ? '本工单替下回库' : '库房已归还'}）。就位后核验四周接缝与外边界。`,
        durationMin: 10 + Math.round(slot.shape.long * 6), slotId: slot.slotId, itemUid: a.itemUid, itemCode: item?.code, at: slot.center,
        gate: `槽位 ${slot.tileId} 清空 · 形状匹配 · 通道无夹具`,
      };
    }
  }
}

export function summarize(steps: PlanStep[]): PlanMetrics {
  let active = 0;
  let maxActive = 0;
  const m: PlanMetrics = { steps: steps.length, removals: 0, installs: 0, supports: 0, unsupports: 0, debonds: 0, fixtureReleases: 0, minutes: 0, maxActiveSupports: 0 };
  for (const st of steps) {
    m.minutes += st.durationMin;
    if (st.type === 'remove') m.removals++;
    if (st.type === 'install') m.installs++;
    if (st.type === 'support') { m.supports++; active++; maxActive = Math.max(maxActive, active); }
    if (st.type === 'unsupport') { m.unsupports++; active = Math.max(0, active - 1); }
    if (st.type === 'debond') m.debonds++;
    if (st.type === 'releaseFixture') m.fixtureReleases++;
  }
  m.maxActiveSupports = maxActive;
  return m;
}

/* ================= 确定性策略构造 ================= */

export const STRATEGY_META: Record<StrategyId, { label: string; desc: string }> = {
  clear: { label: '方案一 · 清场序', desc: '先按子区全部拆出（含支撑/解胶/松夹），再统一装入 P、Q；工序分界清楚，适合班组交接。' },
  flow: { label: '方案二 · 流水换位序', desc: '完成一个子区的拆出与装入后再做下一子区（R0.0→R0.1）；先拆掉 B 使跨区桥 BR3 不再需要支撑，支撑次数最少。' },
  search: { label: '方案三 · 搜索推荐序', desc: '对全部合法动作做 BFS 最短路径搜索，自动满足全部闸门，步数与措施最精简。' },
  naive: { label: '对照 · 现场经验直拆', desc: '不预置支撑/解胶/松夹，按最外侧 D→C→E→A→B 直拆；用于暴露首个会被切断的约束。' },
};

class SequenceBuilder {
  state: ViewState;
  steps: PlanStep[] = [];
  obstruction?: Obstruction;
  constructor(private job: ReworkJob, private strategy: StrategyId) { this.state = initialView(job); }

  setFailure(f: Failure) {
    this.obstruction = { ...f, stepIndex: this.steps.length };
  }

  emit(a: RawAction): boolean {
    const f = checkAction(this.job, this.state, a);
    if (f) { this.setFailure(f); return false; }
    this.steps.push(toStep(this.job, this.steps.length + 1, a, this.state));
    this.state = applyAction(this.job, this.state, a);
    return true;
  }

  prepRemove(role: RoleId): boolean {
    for (const br of this.job.bridges.filter(x => x.bridge === role && !this.state.removed.includes(x.carried) && !this.state.activeSupports.includes(x.id))) {
      if (!this.emit({ type: 'support', bridgeId: br.id })) return false;
    }
    const b = this.job.byRole[role];
    if (b.glued && !this.state.debonded.includes(role)) {
      if (!this.emit({ type: 'debond', role })) return false;
    }
    const fx = this.job.fixtures.find(f => f.blocks.type === 'remove' && f.blocks.ref === role && !this.state.releasedFixtures.includes(f.id));
    if (fx) {
      if (!fx.removable) { this.setFailure(checkAction(this.job, this.state, { type: 'remove', role })!); return false; }
      if (!this.emit({ type: 'releaseFixture', fixtureId: fx.id })) return false;
    }
    return this.emit({ type: 'remove', role });
  }

  cleanupCarried(role: RoleId) {
    for (const br of this.job.bridges.filter(x => x.carried === role && this.state.activeSupports.includes(x.id))) {
      this.emit({ type: 'unsupport', bridgeId: br.id });
    }
  }

  installSlot(slotId: 'P' | 'Q'): boolean {
    const slot = this.job.slots.find(x => x.slotId === slotId)!;
    const fx = this.job.fixtures.find(f => f.blocks.type === 'install' && f.blocks.ref === slotId && !this.state.releasedFixtures.includes(f.id));
    if (fx) {
      if (!fx.removable) { this.setFailure(installFailure(this.job, this.state, slotId)!); return false; }
      if (!this.emit({ type: 'releaseFixture', fixtureId: fx.id })) return false;
    }
    const item = this.state.pool.find(i => i.shape.key === slot.shape.key);
    if (!item) { this.setFailure(installFailure(this.job, this.state, slotId)!); return false; }
    return this.emit({ type: 'install', slotId, itemUid: item.uid });
  }

  plan(ok: boolean, confirmed?: boolean): Plan {
    const meta = STRATEGY_META[this.strategy];
    return {
      strategy: this.strategy, strategyLabel: meta.label, strategyDesc: meta.desc,
      ok, steps: this.steps, obstruction: this.obstruction, metrics: summarize(this.steps), searchConfirmed: confirmed,
    };
  }
}

function buildClear(job: ReworkJob): Plan {
  const b = new SequenceBuilder(job, 'clear');
  for (const role of ['C', 'E', 'D', 'A', 'B'] as RoleId[]) {
    if (!b.prepRemove(role)) return b.plan(false);
    b.cleanupCarried(role);
  }
  for (const slot of ['P', 'Q'] as const) if (!b.installSlot(slot)) return b.plan(false);
  return b.plan(true);
}

function buildFlow(job: ReworkJob): Plan {
  const b = new SequenceBuilder(job, 'flow');
  if (!b.prepRemove('A')) return b.plan(false);
  b.cleanupCarried('A');
  if (!b.prepRemove('B')) return b.plan(false);
  b.cleanupCarried('B');
  if (!b.installSlot('P')) return b.plan(false);
  for (const role of ['C', 'E', 'D'] as RoleId[]) {
    if (!b.prepRemove(role)) return b.plan(false);
    b.cleanupCarried(role);
  }
  if (!b.installSlot('Q')) return b.plan(false);
  return b.plan(true);
}

function buildNaive(job: ReworkJob): Plan {
  const b = new SequenceBuilder(job, 'naive');
  for (const role of ['D', 'C', 'E', 'A', 'B'] as RoleId[]) {
    if (!b.emit({ type: 'remove', role })) return b.plan(false);
  }
  return b.plan(true);
}

/* ================= BFS 穷举（推荐序 + 可达性核验） ================= */

function stateKey(s: ViewState): string {
  return [
    s.removed.slice().sort().join(','),
    s.debonded.slice().sort().join(','),
    s.releasedFixtures.slice().sort().join(','),
    s.activeSupports.slice().sort().join(','),
    s.installedSlots.slice().sort().join(','),
    s.assignments.P?.uid ?? '-', s.assignments.Q?.uid ?? '-',
    s.pool.map(i => i.uid).sort().join(','),
  ].join('|');
}

function legalActions(job: ReworkJob, s: ViewState): RawAction[] {
  const out: RawAction[] = [];
  for (const br of job.bridges) if (!s.activeSupports.includes(br.id) && s.activeSupports.length < job.supportUnits) out.push({ type: 'support', bridgeId: br.id });
  for (const br of job.bridges) if (s.activeSupports.includes(br.id)) out.push({ type: 'unsupport', bridgeId: br.id });
  for (const b of job.bricks) if (b.glued && !s.debonded.includes(b.role) && checkAction(job, s, { type: 'debond', role: b.role }) === null) out.push({ type: 'debond', role: b.role });
  for (const fx of job.fixtures) if (!s.releasedFixtures.includes(fx.id) && checkAction(job, s, { type: 'releaseFixture', fixtureId: fx.id }) === null) out.push({ type: 'releaseFixture', fixtureId: fx.id });
  for (const b of job.bricks) if (!s.removed.includes(b.role) && checkAction(job, s, { type: 'remove', role: b.role }) === null) out.push({ type: 'remove', role: b.role });
  for (const slot of job.slots) {
    if (s.installedSlots.includes(slot.slotId)) continue;
    for (const item of s.pool.filter(i => i.shape.key === slot.shape.key)) {
      const a: RawAction = { type: 'install', slotId: slot.slotId, itemUid: item.uid };
      if (checkAction(job, s, a) === null) out.push(a);
    }
  }
  return out;
}

function bfs(job: ReworkJob): RawAction[] | null {
  const start = initialView(job);
  const startKey = stateKey(start);
  const parent = new Map<string, { key: string; action: RawAction } | null>();
  parent.set(startKey, null);
  const queue: Array<{ s: ViewState; key: string }> = [{ s: start, key: startKey }];
  let guard = 0;
  while (queue.length) {
    if (++guard > 200000) break;
    const cur = queue.shift()!;
    if (cur.s.installedSlots.includes('P') && cur.s.installedSlots.includes('Q')) {
      const actions: RawAction[] = [];
      let k = cur.key;
      while (parent.get(k)) {
        const p = parent.get(k)!;
        actions.push(p.action);
        k = p.key;
      }
      return actions.reverse();
    }
    for (const a of legalActions(job, cur.s)) {
      const ns = applyAction(job, cur.s, a);
      const k = stateKey(ns);
      if (parent.has(k)) continue;
      parent.set(k, { key: cur.key, action: a });
      queue.push({ s: ns, key: k });
    }
  }
  return null;
}

function buildSearch(job: ReworkJob, diagnosis?: Obstruction): Plan {
  const path = bfs(job);
  const meta = STRATEGY_META.search;
  if (!path) {
    return {
      strategy: 'search', strategyLabel: meta.label, strategyDesc: meta.desc, ok: false, steps: [],
      obstruction: diagnosis, metrics: summarize([]), searchConfirmed: false,
    };
  }
  // 最短路径不含非必需的撤撑动作；按“被承托砖拆出后即撤撑”的现场惯例补全收尾
  const aug: RawAction[] = [];
  let sim = initialView(job);
  for (const a of path) {
    aug.push(a);
    sim = applyAction(job, sim, a);
    if (a.type === 'remove') {
      for (const br of job.bridges.filter(br => br.carried === a.role && sim.activeSupports.includes(br.id))) {
        aug.push({ type: 'unsupport', bridgeId: br.id });
        sim = applyAction(job, sim, { type: 'unsupport', bridgeId: br.id });
      }
    }
  }
  let s = initialView(job);
  const steps: PlanStep[] = [];
  aug.forEach((a, i) => {
    steps.push(toStep(job, i + 1, a, s));
    s = applyAction(job, s, a);
  });
  return { strategy: 'search', strategyLabel: meta.label, strategyDesc: meta.desc, ok: true, steps, metrics: summarize(steps), searchConfirmed: true };
}

/* ================= 工单方案集 ================= */

export type PlanSet = Record<StrategyId, Plan>;

export function planJobSet(job: ReworkJob): PlanSet {
  const clear = buildClear(job);
  const flow = buildFlow(job);
  const naive = buildNaive(job);
  const feasible = bfs(job) !== null;
  const diagnosis = flow.obstruction ?? clear.obstruction ?? naive.obstruction ?? undefined;
  const search = buildSearch(job, diagnosis);
  for (const p of [clear, flow, naive]) p.searchConfirmed = feasible;
  return { clear, flow, search, naive };
}

/** 沿推荐流水序给出的首个具体阻碍（用于导出与横幅） */
export function diagnose(job: ReworkJob): Obstruction | undefined {
  return buildFlow(job).obstruction;
}
