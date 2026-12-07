import { AlertTriangle, CheckCircle2, ChevronRight, Crosshair, ListChecks, ScrollText } from 'lucide-react';
import type { PlanSet } from '../lib/planner';
import type { Obstruction, Plan, SeamRow, StrategyId, FocusRef, ReworkJob } from '../model/types';

const ORDER: StrategyId[] = ['search', 'flow', 'clear', 'naive'];
const TYPE_CLASS: Record<string, string> = {
  support: 'rw-step-support', unsupport: 'rw-step-unsupport', debond: 'rw-step-debond',
  releaseFixture: 'rw-step-release', remove: 'rw-step-remove', install: 'rw-step-install',
};
const TYPE_SHORT: Record<string, string> = {
  support: '支撑', unsupport: '撤撑', debond: '解胶', releaseFixture: '松夹', remove: '拆', install: '装',
};

export function PlanCompare({ set, selected, onSelect }: { set: PlanSet; selected: StrategyId; onSelect: (id: StrategyId) => void }) {
  return (
    <section className="rw-panel">
      <header className="rw-panel-head">
        <h2><ListChecks size={15} /> 同区拆装顺序比较</h2>
        <span>{ORDER.length} 条序列</span>
      </header>
      <div className="rw-panel-body rw-plan-cards">
        {ORDER.map(id => {
          const p = set[id];
          const active = selected === id;
          return (
            <button key={id} className={`rw-plan-card ${active ? 'active' : ''} ${p.ok ? 'is-ok' : 'is-fail'}`} onClick={() => onSelect(id)} aria-pressed={active}>
              <span className="rw-plan-top">
                <strong>{p.strategyLabel}</strong>
                {p.ok
                  ? <span className="rw-pill rw-pill-ok"><CheckCircle2 size={12} />可执行</span>
                  : <span className="rw-pill rw-pill-fail"><AlertTriangle size={12} />受阻</span>}
              </span>
              <span className="rw-plan-desc">{p.strategyDesc}</span>
              <span className="rw-plan-metrics">
                <b>{p.metrics.steps}</b> 步 · <b>{p.metrics.minutes}</b> 分 · 撑 <b>{p.metrics.supports}</b> · 解胶 <b>{p.metrics.debonds}</b> · 拆 <b>{p.metrics.removals}</b> / 装 <b>{p.metrics.installs}</b>
              </span>
              {!p.ok && p.obstruction && (
                <span className="rw-plan-block">首个阻碍：{p.obstruction.title}</span>
              )}
              {active && <ChevronRight className="rw-plan-arrow" size={15} />}
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function StepTimeline({ plan, step, onSeek }: { plan: Plan; step: number; onSeek: (n: number) => void }) {
  return (
    <section className="rw-panel rw-timeline-panel">
      <header className="rw-panel-head">
        <h2><ScrollText size={15} /> 作业序列 · 可逐帧暂停</h2>
        <span>{step} / {plan.steps.length}</span>
      </header>
      <div className="rw-timeline">
        {plan.steps.length === 0 && <p className="rw-empty">该序列第一个动作即被闸门拦截，没有可回放步骤；请看下方首个阻碍。</p>}
        {plan.steps.map(st => {
          const current = step === st.n;
          const done = step >= st.n;
          return (
            <button
              key={st.n}
              className={`rw-step ${TYPE_CLASS[st.type]} ${current ? 'current' : ''} ${done ? 'done' : 'future'}`}
              onClick={() => onSeek(st.n)}
              title={st.detail}
            >
              <span className="rw-step-n">{st.n}</span>
              <span className="rw-step-body">
                <span className="rw-step-title"><em>{TYPE_SHORT[st.type]}</em>{st.title}</span>
                {st.gate && <span className="rw-step-gate">{st.gate}</span>}
              </span>
            </button>
          );
        })}
        {plan.obstruction && (
          <div className="rw-step-blocked">
            <AlertTriangle size={14} />
            <div><strong>第 {plan.obstruction.stepIndex} 步后阻断：{plan.obstruction.title}</strong><span>{plan.obstruction.entity}</span></div>
          </div>
        )}
      </div>
    </section>
  );
}

const SEAM_STATUS_CLASS: Record<SeamRow['status'], string> = {
  'intact-glued': 'rw-seam-glue', intact: 'rw-seam-intact', 'outer-held': 'rw-seam-outer',
  'context-kept': 'rw-seam-context', 'opened-vacancy': 'rw-seam-open', 'new-seam': 'rw-seam-new', 'removed-ghost': 'rw-seam-ghost',
};

export function SeamInspector({ job, focus, seams, following, onFollow }: {
  job: ReworkJob; focus: FocusRef; seams: SeamRow[]; following: boolean; onFollow: () => void;
}) {
  const title = focus.kind === 'brick'
    ? `${job.byRole[focus.role].code} · ${job.byRole[focus.role].serial}`
    : `${focus.slotId} 槽 · ${job.slots.find(s => s.slotId === focus.slotId)?.tileId}`;
  return (
    <section className="rw-panel rw-seam-panel">
      <header className="rw-panel-head">
        <h2><Crosshair size={15} /> 周围接缝检查</h2>
        <div className="rw-seam-head-actions">
          <span className="rw-seam-focus">{title}</span>
          {!following && <button className="rw-link-btn" onClick={onFollow}>恢复跟随步骤</button>}
        </div>
      </header>
      <div className="rw-panel-body">
        <div className="rw-seam-grid">
          {seams.map(r => (
            <div key={r.edgeIndex} className={`rw-seam-row ${SEAM_STATUS_CLASS[r.status]}`}>
              <div className="rw-seam-line">
                <span className="rw-edge-badge">e{r.edgeIndex}</span>
                <span className={`rw-seam-status rw-pill`}>{r.statusLabel}</span>
                <span className="rw-seam-len">L={r.length.toFixed(3)}</span>
              </div>
              <div className="rw-seam-counter">对侧：{r.counterpart}</div>
              <p className="rw-seam-note">{r.note}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function ObstructionBanner({ obstruction, onExport }: { obstruction: Obstruction; onExport?: () => void }) {
  return (
    <div className="rw-obstruction" role="alert">
      <div className="rw-obstruction-icon"><AlertTriangle size={22} /></div>
      <div className="rw-obstruction-body">
        <h3>无法达到终态的首个具体阻碍 · 发现于第 {obstruction.stepIndex} 步后（{obstruction.kind}）</h3>
        <p className="rw-ob-title">{obstruction.title}</p>
        <dl className="rw-ob-facts">
          <div><dt>具体实体</dt><dd>{obstruction.entity}</dd></div>
          <div><dt>位置</dt><dd>{obstruction.location}</dd></div>
          <div><dt>机理</dt><dd>{obstruction.reason}</dd></div>
        </dl>
        <ul className="rw-ob-evidence">{obstruction.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>
        <p className="rw-ob-remedy"><strong>现场处置：</strong>{obstruction.remedy}</p>
        {onExport && <button className="rw-btn rw-btn-danger" onClick={onExport}>导出标注阻碍的返工单</button>}
      </div>
    </div>
  );
}

export function FeasibleBanner({ plan }: { plan: Plan }) {
  return (
    <div className="rw-feasible" role="status">
      <CheckCircle2 size={20} />
      <div>
        <strong>终态可达：{plan.strategyLabel} 已通过全部闸门</strong>
        <span>{plan.steps.length} 步 · 预计 {plan.metrics.minutes} 分钟 · 临时支撑峰值 {plan.metrics.maxActiveSupports} 套 · 可暂停在任意步骤检查接缝后导出返工单。</span>
      </div>
    </div>
  );
}
