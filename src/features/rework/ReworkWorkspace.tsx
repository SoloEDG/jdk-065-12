import { useEffect, useMemo, useState } from 'react';
import {
  Download, LayoutGrid, Pause, Play, SkipBack, SkipForward, Wrench,
} from 'lucide-react';
import { buildJob, SITE_META } from './model/job';
import { planJobSet } from './lib/planner';
import { replayView, inspectSeams } from './lib/playback';
import { downloadWorkOrder } from './lib/exportOrder';
import type { ReworkDrawModel } from './lib/drawRework';
import { ReworkCanvas } from './ui/ReworkCanvas';
import { BrickArchivePanel, InventoryPanel } from './ui/LeftPanels';
import { FeasibleBanner, ObstructionBanner, PlanCompare, SeamInspector, StepTimeline } from './ui/RightPanels';
import type { FocusRef, Plan, SiteMode, StrategyId } from './model/types';
import './rework.css';

const SITE_OPTIONS: SiteMode[] = ['standard', 'locked', 'short'];

function PlaybackBar({ plan, step, playing, toggle, seek }: {
  plan: Plan;
  step: number; playing: boolean; toggle: () => void; seek: (n: number) => void;
}) {
  const total = plan.steps.length;
  const current = step > 0 ? plan.steps[step - 1] : null;
  return (
    <div className="rw-playback">
      <div className="rw-play-buttons">
        <button className="rw-icon-btn" aria-label="回到初始现场" onClick={() => seek(0)} disabled={step === 0}><SkipBack size={16} /></button>
        <button className="rw-play-btn" aria-label={playing ? '暂停预览' : '播放序列'} onClick={toggle}>
          {playing ? <Pause size={17} /> : <Play size={17} />}
        </button>
        <button className="rw-icon-btn" aria-label="下一步" onClick={() => seek(Math.min(total, step + 1))} disabled={step >= total}><SkipForward size={16} /></button>
      </div>
      <input
        className="rw-range"
        aria-label="返工步骤"
        type="range"
        min={0}
        max={total}
        value={step}
        onChange={e => seek(+e.target.value)}
      />
      <span className="rw-step-count">{step} / {total}</span>
      <span className="rw-current-title" title={current?.title}>{current ? `第 ${current.n} 步 · ${current.title}` : '初始现场 · 五砖在位'}</span>
    </div>
  );
}

function Legend() {
  const items: Array<[string, string, string]> = [
    ['#e7a263', '在位实际砖', 'dot'],
    ['#276d78', '新组合整砖', 'rect'],
    ['#8aa0ab', '已拆幽灵位', 'dash'],
    ['#b07d2b', '临时支撑', 'tri'],
    ['#c2703d', '夹具', 'clamp'],
    ['#197888', '唯一抽出路径', 'arrow'],
  ];
  return (
    <div className="rw-legend">
      {items.map(([color, label, kind]) => (
        <span key={label} className="rw-legend-item">
          {kind === 'dot' && <i className="rw-lg-dot" style={{ background: color }} />}
          {kind === 'rect' && <i className="rw-lg-rect" style={{ background: color }} />}
          {kind === 'dash' && <i className="rw-lg-dash" style={{ borderColor: color }} />}
          {kind === 'tri' && <i className="rw-lg-tri" style={{ borderBottomColor: color }} />}
          {kind === 'clamp' && <i className="rw-lg-clamp" style={{ background: color }} />}
          {kind === 'arrow' && <i className="rw-lg-arrow" style={{ borderTopColor: color }} />}
          {label}
        </span>
      ))}
    </div>
  );
}

export function ReworkWorkspace({ onBack }: { onBack: () => void }) {
  const [regionIndex, setRegionIndex] = useState(0);
  const [site, setSite] = useState<SiteMode>('standard');
  const [strategy, setStrategy] = useState<StrategyId>('search');
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [pinned, setPinned] = useState<FocusRef | null>(null);
  const [notice, setNotice] = useState('');

  const job = useMemo(() => buildJob(regionIndex, site), [regionIndex, site]);
  const planSet = useMemo(() => planJobSet(job), [job]);
  const plan = planSet[strategy];

  useEffect(() => { setStep(0); setPlaying(false); setPinned(null); setNotice(''); }, [job, strategy]);

  useEffect(() => {
    if (!playing) return;
    if (step >= plan.steps.length) { setPlaying(false); return; }
    const t = window.setTimeout(() => setStep(s => Math.min(plan.steps.length, s + 1)), 1150);
    return () => window.clearTimeout(t);
  }, [playing, step, plan.steps.length]);

  const view = useMemo(() => replayView(job, plan, step), [job, plan, step]);

  const followFocus = useMemo<FocusRef>(() => {
    if (pinned) return pinned;
    for (let i = Math.min(step, plan.steps.length) - 1; i >= 0; i--) {
      const st = plan.steps[i];
      if (st.brickRole) return { kind: 'brick', role: st.brickRole };
      if (st.slotId) return { kind: 'slot', slotId: st.slotId };
    }
    return { kind: 'brick', role: 'C' };
  }, [pinned, plan, step]);

  const seams = useMemo(() => inspectSeams(job, followFocus, view), [job, followFocus, view]);
  const atEnd = step >= plan.steps.length;
  const blockedFixtureId = useMemo(() => {
    if (!plan.obstruction || plan.obstruction.kind !== 'fixture-block') return undefined;
    return job.fixtures.find(f => plan.obstruction!.entity.includes(f.id))?.id;
  }, [plan.obstruction, job]);

  const model: ReworkDrawModel = useMemo(() => ({
    job, view, focus: followFocus, seams, step, plan,
    blockedFixtureId: atEnd ? blockedFixtureId : undefined,
  }), [job, view, followFocus, seams, step, plan, atEnd, blockedFixtureId]);

  function seek(n: number) { setPlaying(false); setStep(n); }
  function togglePlay() {
    if (step >= plan.steps.length) setStep(0);
    setPlaying(v => !v);
  }
  function exportOrder() {
    downloadWorkOrder(job, planSet, plan);
    setNotice(`返工单已导出：返工单-${job.regionCode}-${job.site}.md（含方案比较与${plan.obstruction ? '首个具体阻碍' : '可执行序列'}）`);
  }

  return (
    <div className="rw-app">
      <header className="rw-masthead">
        <div className="rw-identity">
          <span className="rw-logo"><Wrench size={24} /></span>
          <div>
            <p>FIELD REWORK · FIXED INVENTORY · GOLDEN SUBDIVISION</p>
            <h1>现场返工规划 <span>同区拆装顺序 · 支撑时序 · 接缝暂停核验</span></h1>
          </div>
        </div>
        <div className="rw-head-controls">
          <label className="rw-field">被选区域
            <select value={regionIndex} onChange={e => setRegionIndex(+e.target.value)} aria-label="选择被选区域">
              {Array.from({ length: 10 }, (_, i) => <option key={i} value={i}>{`R${String(i + 1).padStart(2, '0')} 扇区`}</option>)}
            </select>
          </label>
          <label className="rw-field">现场工况
            <select value={site} onChange={e => setSite(e.target.value as SiteMode)} aria-label="选择现场工况">
              {SITE_OPTIONS.map(m => <option key={m} value={m}>{SITE_META[m].label}</option>)}
            </select>
          </label>
          <button className="rw-btn rw-btn-ghost" onClick={onBack}><LayoutGrid size={15} /> 图案工坊</button>
        </div>
      </header>

      <div className="rw-site-note"><strong>{job.regionCode}</strong><span>{job.siteNote}</span><span className="rw-area">面积守恒 {job.areaCurrent.toFixed(4)} = {job.areaTarget.toFixed(4)}</span></div>

      {plan.obstruction
        ? <ObstructionBanner obstruction={plan.obstruction} onExport={exportOrder} />
        : <FeasibleBanner plan={plan} />}

      <main className="rw-grid">
        <aside className="rw-col rw-left-col">
          <InventoryPanel job={job} view={view} />
          <BrickArchivePanel job={job} focus={followFocus} onSelect={r => setPinned({ kind: 'brick', role: r })} />
        </aside>

        <section className="rw-col rw-center-col">
          <div className="rw-canvas-card">
            <div className="rw-canvas-title">
              <strong>{job.regionLabel}</strong>
              <span>现装 5 块二级砖 → 终态 P/Q 两块整砖 · 外边界不变</span>
            </div>
            <div className="rw-canvas-wrap">
              <ReworkCanvas model={model} onPick={setPinned} />
            </div>
            <Legend />
            <PlaybackBar plan={plan} step={step} playing={playing} toggle={togglePlay} seek={seek} />
            <p className="rw-status" role="status">{notice || `规则：每种砖登记胶接状态、可抓取边与唯一抽出口；临时支撑必须在对应拆砖步之前到位；库存只含实际已归还砖。`}</p>
          </div>
          <SeamInspector job={job} focus={followFocus} seams={seams} following={!pinned} onFollow={() => setPinned(null)} />
        </section>

        <aside className="rw-col rw-right-col">
          <PlanCompare set={planSet} selected={strategy} onSelect={setStrategy} />
          <StepTimeline plan={plan} step={step} onSeek={seek} />
          <section className="rw-panel rw-export-panel">
            <header className="rw-panel-head"><h2><Download size={15} /> 返工单导出</h2><span>Markdown</span></header>
            <div className="rw-panel-body">
              <p className="rw-rule">导出当前选定方案「{plan.strategyLabel}」的完整返工单：砖档案、库存台账、四方案比较、逐步序列、支撑到位时序与接缝检查要求；若终态不可达，显式标出首个具体阻碍、证据与处置建议。</p>
              <button className="rw-btn rw-btn-primary rw-full" onClick={exportOrder}><Download size={16} /> 导出返工单（.md）</button>
              {notice && <p className="rw-export-ok">{notice}</p>}
            </div>
          </section>
        </aside>
      </main>

      <footer className="rw-footer">
        <span>黄金细分只改变区域内部组合，外边界与面积保持守恒</span>
        <span>预览可暂停在每一步 · 点击砖/槽检查周围接缝 · 阻碍以首个不可绕过约束为准</span>
      </footer>
    </div>
  );
}
