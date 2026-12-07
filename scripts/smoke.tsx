/* 运行时冒烟：SSR 渲染容器 + mock Canvas 执行全部绘制分支 */
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { ReworkWorkspace } from '../src/features/rework/ReworkWorkspace';
import { PlanCompare, StepTimeline, SeamInspector, ObstructionBanner, FeasibleBanner } from '../src/features/rework/ui/RightPanels';
import { InventoryPanel, BrickArchivePanel } from '../src/features/rework/ui/LeftPanels';
import { buildJob } from '../src/features/rework/model/job';
import { planJobSet } from '../src/features/rework/lib/planner';
import { replayView, inspectSeams } from '../src/features/rework/lib/playback';
import { drawRework, pickFocus } from '../src/features/rework/lib/drawRework';
import { buildWorkOrderMarkdown } from '../src/features/rework/lib/exportOrder';
import type { SiteMode, StrategyId, FocusRef } from '../src/features/rework/model/types';

let failures = 0;
const ok = (cond: boolean, msg: string) => { if (!cond) { failures++; console.error('✗', msg); } };

// 1) SSR 渲染默认容器
const html = renderToStaticMarkup(React.createElement(ReworkWorkspace, { onBack: () => {} }));
for (const token of ['现场返工规划', '固定库存台账', '实际砖档案', '同区拆装顺序比较', '作业序列', '周围接缝检查', '导出返工单', 'R01', '搜索推荐序', '临时支撑']) {
  ok(html.includes(token), `SSR html 缺少文本: ${token}`);
}
console.log('SSR workspace markup length:', html.length);

// 2) mock canvas ctx 执行所有绘制分支
function mockCtx(): CanvasRenderingContext2D {
  const store: Record<string, unknown> = {};
  const noop = () => {};
  return new Proxy(store, {
    get(t, prop) {
      if (prop in t) return t[prop as string];
      if (prop === 'canvas') return { width: 800, height: 800 };
      return noop;
    },
    set(t, prop, value) { t[prop as string] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
}

const modes: SiteMode[] = ['standard', 'locked', 'short'];
const sids: StrategyId[] = ['clear', 'flow', 'search', 'naive'];
let drawCalls = 0;
for (let ri = 0; ri < 10; ri++) {
  for (const mode of modes) {
    const job = buildJob(ri, mode);
    const set = planJobSet(job);
    // 面板 SSR
    const pc = renderToStaticMarkup(React.createElement(PlanCompare, { set, selected: 'search', onSelect: () => {} }));
    ok(pc.includes('方案'), `R${ri} ${mode} PlanCompare render`);
    for (const sid of sids) {
      const plan = set[sid];
      for (let step = 0; step <= plan.steps.length; step++) {
        const view = replayView(job, plan, step);
        const atEnd = step >= plan.steps.length;
        const blocked = plan.obstruction?.kind === 'fixture-block'
          ? job.fixtures.find(f => plan.obstruction!.entity.includes(f.id))?.id : undefined;
        const focuses: FocusRef[] = [
          ...job.bricks.map(b => ({ kind: 'brick' as const, role: b.role })),
          { kind: 'slot' as const, slotId: 'P' as const },
          { kind: 'slot' as const, slotId: 'Q' as const },
          null,
        ] as FocusRef[];
        for (const focus of focuses) {
          const seams = focus ? inspectSeams(job, focus, view) : [];
          try {
            drawRework(mockCtx(), {
              job, view, focus, seams, step, plan,
              blockedFixtureId: atEnd ? blocked : undefined,
            });
            drawCalls++;
          } catch (e) {
            failures++;
            console.error(`drawRework threw R${ri} ${mode} ${sid} step${step} focus=${JSON.stringify(focus)}:`, e);
          }
        }
        // 时间线 / 接缝 / 库存 / 档案 SSR
        renderToStaticMarkup(React.createElement(StepTimeline, { plan, step, onSeek: () => {} }));
        renderToStaticMarkup(React.createElement(InventoryPanel, { job, view }));
        const f0: FocusRef = { kind: 'brick', role: 'C' };
        renderToStaticMarkup(React.createElement(BrickArchivePanel, { job, focus: f0, onSelect: () => {} }));
        if (focuses[0]) renderToStaticMarkup(React.createElement(SeamInspector, { job, focus: focuses[0], seams: inspectSeams(job, focuses[0], view), following: true, onFollow: () => {} }));
      }
      if (plan.obstruction) renderToStaticMarkup(React.createElement(ObstructionBanner, { obstruction: plan.obstruction }));
      else renderToStaticMarkup(React.createElement(FeasibleBanner, { plan }));
      // 返工单 Markdown 生成（含导出内容）
      const md = buildWorkOrderMarkdown(job, set, plan);
      ok(md.includes('现场返工单'), `R${ri} ${mode} ${sid} md title`);
      if (!plan.ok && plan.obstruction) ok(md.includes(plan.obstruction.entity.slice(0, 6)), `R${ri} ${mode} ${sid} md 含阻碍实体`);
    }
  }
  // 拾取函数冒烟
  const job0 = buildJob(ri, 'standard');
  const set0 = planJobSet(job0);
  const f = pickFocus(job0, 400 + job0.byRole.C.center.x * 345, 400 + job0.byRole.C.center.y * 345);
  ok(!!f, `R${ri} pickFocus at C center`);
  const endView = replayView(job0, set0.flow, set0.flow.steps.length);
  const pSlot = job0.slots[0];
  const fEnd = pickFocus(job0, 400 + pSlot.center.x * 345, 400 + pSlot.center.y * 345, endView);
  ok(fEnd?.kind === 'slot' && fEnd.slotId === 'P', `R${ri} final pick at P center selects installed slot, got ${JSON.stringify(fEnd)}`);
}
console.log('drawRework calls:', drawCalls);
console.log(failures === 0 ? 'SMOKE PASSED' : `${failures} SMOKE FAILURES`);
process.exit(failures ? 1 : 0);
