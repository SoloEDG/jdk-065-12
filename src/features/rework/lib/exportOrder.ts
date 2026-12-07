import { catalog } from '../../tiles';
import { rootEdgeIndex } from './geom';
import { replayView } from './playback';
import type { PlanSet } from './planner';
import type { Plan, ReworkJob, ReworkBrick, RoleId } from '../model/types';

const TYPE_TAG: Record<string, string> = {
  support: '【支撑到位】', unsupport: '【撤撑】', debond: '【解胶】',
  releaseFixture: '【松夹】', remove: '【拆出】', install: '【装入】',
};

function cell(v: unknown): string {
  return String(v ?? '—').replace(/\r?\n/g, ' ').replace(/\|/g, '丨');
}

function edgeDesc(job: ReworkJob, b: ReworkBrick, i: number): string {
  const e = b.edges[i];
  const ri = rootEdgeIndex(e, job.region.points);
  let where: string;
  if (ri >= 0) where = `区域外边界(根边${ri})`;
  else {
    const other = job.bricks.find(o => o.role !== b.role && o.edges.some(f => f.key === e.key));
    where = other ? `与 ${other.code} 共缝` : '内部边';
  }
  return `e${i}（长 ${e.length.toFixed(3)}，${where}）`;
}

export function buildWorkOrderMarkdown(job: ReworkJob, set: PlanSet, selected: Plan): string {
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const end = replayView(job, selected, selected.steps.length);
  const obs = selected.obstruction;
  const L: string[] = [];

  L.push(`# 现场返工单 · ${job.regionCode}（${job.regionLabel}）`);
  L.push('');
  L.push(`- 生成时间：${stamp}`);
  L.push(`- 现场工况：${job.siteLabel}`);
  L.push(`- 工况记录：${job.siteNote}`);
  L.push(`- 规划规则：固定库存；只借用库存中实际已归还的整砖；替下的完整整砖方可重新入库。`);
  L.push(`- 面积守恒核验：现装五砖面积 ${job.areaCurrent.toFixed(6)} = 终态两槽面积 ${job.areaTarget.toFixed(6)} = 原区面积；外边界保持不变。`);
  L.push('');

  if (obs) {
    L.push(`> ## ⚠ 终态不可达 · 首个具体阻碍（发现于已执行 ${obs.stepIndex} 步之后）`);
    L.push(`> **${obs.title}**`);
    L.push(`> 实体：${obs.entity}`);
    L.push(`> 位置：${obs.location}`);
    L.push(`> 说明：${obs.reason}`);
    L.push('');
  } else {
    L.push(`> ✅ 选定方案「${selected.strategyLabel}」经逐步闸门校验可执行，共 ${selected.steps.length} 步、预计 ${selected.metrics.minutes} 分钟；BFS 穷举核验存在可行序列。`);
    L.push('');
  }

  L.push('## 一、被选区域与终态组合');
  L.push('');
  L.push('| 槽位 | 几何节点 | 砖型 | 形状签名（砖型/最长边） | 覆盖的现装砖 |');
  L.push('| --- | --- | --- | --- | --- |');
  for (const s of job.slots) {
    L.push(`| ${s.slotId} · ${cell(s.label)} | ${s.tileId} | ${catalog[s.kind].name} | ${s.shape.key} | ${s.covers.join('、')} |`);
  }
  L.push('');
  L.push('终态 P、Q 两块整砖的几何并集恰好等于被选根扇区，外边界（弦边 + 两条径向边）与原黄金细分区域一致。');
  L.push('');

  L.push('## 二、实际砖档案（胶接 / 可抓取边 / 唯一抽出口）');
  L.push('');
  L.push('| 砖号 | 实物序列号 | 几何节点 | 砖型 | 已胶接 | 可抓取边（调查记录） | 唯一抽出口 | 支撑/夹具角色 |');
  L.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const b of job.bricks) {
    const bridgeRole = job.bridges.filter(br => br.bridge === b.role || br.carried === b.role)
      .map(br => `${br.id}(${br.bridge === b.role ? '拆桥侧' : '承托侧'})`).join('、') || '—';
    const fx = job.fixtures.filter(f => (f.blocks.type === 'remove' && f.blocks.ref === b.role) || b.fixtureId === f.id)
      .map(f => f.code).join('、');
    L.push(`| ${b.code} | ${b.serial} | ${b.tileId} | ${catalog[b.kind].name} | ${b.glued ? '是' : '否'} | ${b.grips.map(i => edgeDesc(job, b, i)).join('；')} | ${b.exitId}${b.exitId.startsWith('cell:') ? `（经 ${b.exitId.slice(5)} 砖单元空位）` : '（外部抽出口）'} | ${bridgeRole}${fx ? `；夹具 ${fx}` : ''} |`);
  }
  L.push('');

  L.push('## 三、固定库存台账（仅实际已归还砖可借）');
  L.push('');
  L.push('### 3.1 开工前在库');
  L.push('');
  L.push('| 料号 | 形状签名 | 来源 | 备注 |');
  L.push('| --- | --- | --- | --- |');
  for (const it of job.stock) L.push(`| ${it.code} | ${it.shape.key} | 库房已归还 | ${cell(it.note)} |`);
  L.push('');
  L.push('### 3.2 本工单替下并重新入库的完整整砖（按选定方案实际拆出）');
  L.push('');
  const returned = end.pool.filter(i => i.origin === 'job-returned');
  if (returned.length) {
    L.push('| 原砖（砖号 / 序列号） | 形状签名 | 几何节点 | 状态 |');
    L.push('| --- | --- | --- | --- |');
    for (const it of returned) {
      const role = it.uid.startsWith('RET:') ? (it.uid.slice(4) as RoleId) : null;
      const b = role ? job.byRole[role] : null;
      L.push(`| ${b ? `${b.code} / ${b.serial}` : cell(it.code)} | ${it.shape.key} | ${b?.tileId ?? '—'} | 完整整砖，已登记回库，可被后续步骤借用 |`);
    }
  } else {
    L.push('（选定方案在阻断前尚未拆出任何砖。）');
  }
  L.push('');
  L.push('### 3.3 终态借出分配');
  L.push('');
  for (const slotId of ['P', 'Q'] as const) {
    const a = end.assignments[slotId];
    const slot = job.slots.find(s => s.slotId === slotId)!;
    L.push(`- ${slotId} 槽（${slot.tileId}，${slot.shape.key}）← ${a ? `借用库存砖 ${a.code}（${a.uid}）` : '未装入'}`);
  }
  L.push('');

  L.push('## 四、同区域方案比较');
  L.push('');
  L.push('| 方案 | 结论 | 步数 | 预计工时(分) | 支撑安装/撤除 | 解胶 | 松夹 | 拆出 | 装入 | 峰值同时支撑 |');
  L.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const id of ['clear', 'flow', 'search', 'naive'] as const) {
    const p = set[id];
    L.push(`| ${cell(p.strategyLabel)} | ${p.ok ? '✅ 可执行' : `⛔ 受阻：${cell(p.obstruction?.title ?? '未知')}`} | ${p.metrics.steps} | ${p.metrics.minutes} | ${p.metrics.supports}/${p.metrics.unsupports} | ${p.metrics.debonds} | ${p.metrics.fixtureReleases} | ${p.metrics.removals} | ${p.metrics.installs} | ${p.metrics.maxActiveSupports} |`);
  }
  L.push('');
  for (const id of ['clear', 'flow', 'search', 'naive'] as const) {
    L.push(`- **${set[id].strategyLabel}**：${set[id].strategyDesc}`);
  }
  L.push('');

  L.push(`## 五、选定作业序列（${selected.strategyLabel}）`);
  L.push('');
  if (!selected.steps.length) L.push('（第一个动作即被闸门拦截，未产生可执行步骤；见第六节阻碍。）');
  for (const st of selected.steps) {
    L.push(`### 步骤 ${st.n} ${TYPE_TAG[st.type] ?? ''} ${st.title}（约 ${st.durationMin} 分钟）`);
    L.push('');
    L.push(`- 作业内容：${st.detail}`);
    if (st.gate) L.push(`- 约束兑现：${st.gate}`);
    L.push('');
  }

  L.push('## 六、临时支撑到位时序（安全闸门）');
  L.push('');
  const supportSteps = selected.steps.filter(st => st.type === 'support' || st.type === 'unsupport');
  if (supportSteps.length) {
    L.push('| 步骤 | 动作 | 支撑位 | 必须先于 |');
    L.push('| --- | --- | --- | --- |');
    for (const st of supportSteps) {
      const br = job.bridges.find(b => b.id === st.bridgeId);
      L.push(`| ${st.n} | ${st.type === 'support' ? '支撑必须到位并验收' : '撤除支撑'} | ${br ? `${br.code} (${br.at.x.toFixed(3)}, ${br.at.y.toFixed(3)})` : '—'} | ${br ? (st.type === 'support' ? `拆除 ${job.byRole[br.bridge].code}` : `${job.byRole[br.carried].code} 已拆`) : '—'} |`);
    }
  } else {
    L.push('选定序列中没有支撑工序（顺序已使支撑桥不再承载）。');
  }
  L.push('');

  L.push('## 七、接缝暂停检查要求');
  L.push('');
  L.push('1. 每完成一步，在预览中暂停并检查焦点砖三条边的周围接缝：胶缝是否随解胶打开、共边段是否错台、邻区保留缝是否受扰动。');
  L.push('2. 拆出砖经指定空位抽出时，核对抽出口与箭头方向；不得改用档案未登记的其他空位。');
  L.push('3. 新砖装入后逐段核验与旧砖/邻区的共边长度与方向刻线，确认外边界与原区完全重合后方可进入下一步。');
  L.push('');

  L.push('## 八、可达性结论与首个具体阻碍');
  L.push('');
  const feasibleAny = set.search.searchConfirmed && set.search.ok;
  L.push(`- 穷举核验（BFS 状态空间）：${feasibleAny ? '存在至少一条合法拆出/装入序列，终态可达成。' : '未找到任何合法序列，终态在当前库存与现场约束下不可达成。'}`);
  if (obs) {
    L.push('');
    L.push(`### ⛔ 首个具体阻碍（${obs.kind}）`);
    L.push('');
    L.push(`- 发现位置：选定序列执行到第 **${obs.stepIndex}** 步时`);
    L.push(`- 阻碍标题：${obs.title}`);
    L.push(`- 具体实体：${obs.entity}`);
    L.push(`- 空间位置：${obs.location}`);
    if (obs.attempted) L.push(`- 被拦截动作：${obs.attempted}`);
    L.push(`- 机理：${obs.reason}`);
    L.push('- 证据：');
    for (const e of obs.evidence) L.push(`  - ${e}`);
    L.push(`- 现场处置建议：${obs.remedy}`);
  } else {
    L.push('');
    L.push('选定方案无阻断。若现场实际砖档案（胶接/抓取边/抽出口/夹具状态）与本单不符，应以现场复核记录为准重新排程并重新导出本单。');
  }
  L.push('');

  L.push('## 九、签认');
  L.push('');
  L.push('| 施工负责人 | 质检（接缝/边界） | 库存管料 | 夹具权属方（如涉及） |');
  L.push('| --- | --- | --- | --- |');
  L.push('|  |  |  |  |');
  L.push('');
  L.push('— 本返工单由「无周期 · 准晶镶嵌图案工坊 · 现场返工规划」生成，几何沿用黄金细分守恒边界。');
  return L.join('\n');
}

export function downloadWorkOrder(job: ReworkJob, set: PlanSet, selected: Plan) {
  const md = buildWorkOrderMarkdown(job, set, selected);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `返工单-${job.regionCode}-${job.site}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
