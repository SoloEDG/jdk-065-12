/* 引擎自检：esbuild 打包后用 node 运行，不进入 tsconfig include */
import { buildJob } from '../src/features/rework/model/job';
import { planJobSet } from '../src/features/rework/lib/planner';
import { replayView, inspectSeams } from '../src/features/rework/lib/playback';
import type { SiteMode } from '../src/features/rework/model/types';

let failures = 0;
const assert = (cond: boolean, msg: string) => {
  if (!cond) { failures++; console.error('  ✗ ASSERT FAIL:', msg); }
};

const modes: SiteMode[] = ['standard', 'locked', 'short'];
for (let ri = 0; ri < 10; ri++) {
  for (const mode of modes) {
    const job = buildJob(ri, mode);
    const rootArea = Math.abs((job.region.points[1].x * job.region.points[2].y - job.region.points[1].y * job.region.points[2].x)) / 2;
    assert(Math.abs(job.areaCurrent - rootArea) < 1e-6, `R${ri} ${mode} current area ${job.areaCurrent} != root ${rootArea}`);
    assert(Math.abs(job.areaTarget - rootArea) < 1e-6, `R${ri} ${mode} target area ${job.areaTarget} != root`);
    assert(job.bricks.length === 5, `R${ri} has 5 bricks`);
    assert(job.slots.length === 2, `R${ri} has 2 slots`);
    const set = planJobSet(job);
    if (mode === 'standard') {
      for (const id of ['clear', 'flow', 'search'] as const) {
        assert(set[id].ok, `R${ri} standard ${id} should be feasible: ${set[id].obstruction?.title}`);
        const end = replayView(job, set[id], set[id].steps.length);
        assert(end.installedSlots.includes('P') && end.installedSlots.includes('Q'), `R${ri} ${id} replay installs P,Q`);
        assert(['A', 'B', 'C', 'D', 'E'].every(r => end.removed.includes(r as never)), `R${ri} ${id} all removed`);
      }
      assert(!set.naive.ok && set.naive.obstruction?.kind === 'support-bridge-cut', `R${ri} naive should hit support bridge`);
    } else if (mode === 'locked') {
      for (const id of ['clear', 'flow', 'search'] as const) {
        assert(!set[id].ok, `R${ri} locked ${id} should fail`);
        assert(set[id].obstruction?.kind === 'fixture-block', `R${ri} locked ${id} obstruction=${set[id].obstruction?.kind}`);
        assert(set[id].obstruction?.entity.includes('F2'), `R${ri} locked obstruction names F2`);
      }
    } else {
      for (const id of ['clear', 'flow', 'search'] as const) {
        assert(!set[id].ok, `R${ri} short ${id} should fail`);
        assert(set[id].obstruction?.kind === 'inventory-shortage', `R${ri} short ${id} obstruction=${set[id].obstruction?.kind}`);
      }
    }
  }
}

// 详细打印 R0 各方案
const job0 = buildJob(0, 'standard');
const set0 = planJobSet(job0);
for (const id of ['clear', 'flow', 'search', 'naive'] as const) {
  const p = set0[id];
  console.log(`\n=== R0 standard / ${p.strategyLabel} ok=${p.ok} steps=${p.steps.length} mins=${p.metrics.minutes} maxSup=${p.metrics.maxActiveSupports} ===`);
  for (const st of p.steps) console.log(`  ${String(st.n).padStart(2)}. [${st.type.padEnd(15)}] ${st.title}`);
  if (p.obstruction) console.log(`  OBSTRUCTION@${p.obstruction.stepIndex}: ${p.obstruction.kind} | ${p.obstruction.entity}\n     ${p.obstruction.reason}`);
}

for (const mode of ['locked', 'short'] as const) {
  const j = buildJob(0, mode);
  const s = planJobSet(j);
  console.log(`\n=== R0 ${mode} flow obstruction ===`);
  const o = s.flow.obstruction!;
  console.log(`  stepIndex=${o.stepIndex} kind=${o.kind}`);
  console.log(`  title: ${o.title}`);
  console.log(`  entity: ${o.entity}`);
  console.log(`  location: ${o.location}`);
  console.log(`  reason: ${o.reason}`);
  console.log(`  remedy: ${o.remedy}`);
  console.log(`  search.ok=${s.search.ok} searchConfirmed=${s.search.searchConfirmed} clear.stepCount=${s.clear.steps.length} flow.stepCount=${s.flow.steps.length}`);
}

// 接缝检查冒烟
const flow = set0.flow;
const v0 = replayView(job0, flow, 0);
const rows0 = inspectSeams(job0, { kind: 'brick', role: 'E' }, v0);
console.log('\n=== Seams at step0 focus E (internal) ===');
for (const r of rows0) console.log(`  e${r.edgeIndex} L=${r.length.toFixed(3)} [${r.statusLabel}] -> ${r.counterpart}`);
const vEnd = replayView(job0, flow, flow.steps.length);
const rowsP = inspectSeams(job0, { kind: 'slot', slotId: 'P' }, vEnd);
console.log('=== Seams at final focus P ===');
for (const r of rowsP) console.log(`  e${r.edgeIndex} L=${r.length.toFixed(3)} [${r.statusLabel}] -> ${r.counterpart} | ${r.note.slice(0, 60)}`);
const vMid = replayView(job0, flow, 6);
const rowsB = inspectSeams(job0, { kind: 'brick', role: 'B' }, vMid);
console.log('=== Seams at step6 focus B ===');
for (const r of rowsB) console.log(`  e${r.edgeIndex} L=${r.length.toFixed(3)} [${r.statusLabel}] -> ${r.counterpart}`);

// 邻区上下文接缝匹配数量
let contextMatches = 0;
for (const b of job0.bricks) for (const e of b.edges) {
  const hit = job0.contextTiles.some(t => t.points.some((p, i) => {
    const q = t.points[(i + 1) % 3];
    const cr = Math.abs((q.x - p.x) * (e.a.y - p.y) - (q.y - p.y) * (e.a.x - p.x));
    return cr < 1e-5 && Math.hypot(p.x - e.a.x, p.y - e.a.y) < 1e-4;
  }));
  if (hit) contextMatches++;
}
console.log(`\nR0 brick edges with context-tile endpoint match: ${contextMatches}/15`);

console.log(failures === 0 ? '\nALL SELF-CHECKS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
