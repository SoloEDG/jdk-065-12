import { Boxes, Hand, Package } from 'lucide-react';
import { catalog } from '../../tiles';
import type { FocusRef, ReworkJob, ViewState } from '../model/types';

export function InventoryPanel({ job, view }: { job: ReworkJob; view: ViewState }) {
  const returned = view.pool.filter(i => i.origin === 'job-returned');
  const stock = view.pool.filter(i => i.origin === 'returned-stock');
  const borrowed = (['P', 'Q'] as const).map(s => ({ slot: s, a: view.assignments[s] })).filter(x => x.a);
  return (
    <section className="rw-panel">
      <header className="rw-panel-head">
        <h2><Package size={15} /> 固定库存台账</h2>
        <span>当前可用 {view.pool.length} 块 · 仅实际已归还</span>
      </header>
      <div className="rw-panel-body">
        <p className="rw-rule">只借池内实物砖；替下的完整整砖在拆出步骤后才重新入池，未登记砖不得使用。</p>
        <div className="rw-inv-group">
          <div className="rw-inv-title"><Boxes size={13} /> 库房在库（开工前已归还）{stock.length ? `· ${stock.length}` : '· 已全部借出'}</div>
          {stock.map(i => (
            <div className="rw-inv-row" key={i.uid}>
              <span className={`rw-shape-dot ${i.shape.kind}`} />
              <div className="rw-inv-main"><strong>{i.code}</strong><small>{i.shape.key} · {catalog[i.shape.kind].name}</small></div>
              <span className="rw-badge rw-badge-stock">已归还</span>
            </div>
          ))}
        </div>
        <div className="rw-inv-group">
          <div className="rw-inv-title"><Hand size={13} /> 本工单替下回库 {returned.length ? `· ${returned.length}` : ''}</div>
          {returned.length === 0 && <p className="rw-empty">拆出的整砖将在此登记回库并可被后续装入借用。</p>}
          {returned.map(i => (
            <div className="rw-inv-row rw-inv-returned" key={i.uid}>
              <span className={`rw-shape-dot ${i.shape.kind}`} />
              <div className="rw-inv-main"><strong>{i.code}</strong><small>{i.shape.key} · {catalog[i.shape.kind].name}</small></div>
              <span className="rw-badge rw-badge-return">回库</span>
            </div>
          ))}
        </div>
        <div className="rw-inv-group">
          <div className="rw-inv-title">已借出到终态槽位</div>
          {borrowed.length === 0 && <p className="rw-empty">尚未执行装入步骤。</p>}
          {borrowed.map(({ slot, a }) => (
            <div className="rw-inv-row" key={slot}>
              <span className="rw-slot-tag">{slot}</span>
              <div className="rw-inv-main"><strong>{a!.code}</strong><small>装入 {job.slots.find(s => s.slotId === slot)?.tileId} 槽</small></div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function BrickArchivePanel({ job, focus, onSelect }: { job: ReworkJob; focus: FocusRef; onSelect: (r: 'A' | 'B' | 'C' | 'D' | 'E') => void }) {
  const focusRole = focus.kind === 'brick' ? focus.role : null;
  const selected = focusRole ? job.byRole[focusRole] : null;
  return (
    <section className="rw-panel">
      <header className="rw-panel-head">
        <h2><Hand size={15} /> 实际砖档案</h2>
        <span>{job.bricks.length} 块 · 点击查看</span>
      </header>
      <div className="rw-panel-body rw-brick-list">
        {job.bricks.map(b => {
          const active = focusRole === b.role;
          const bridge = job.bridges.find(br => br.bridge === b.role || br.carried === b.role);
          return (
            <button key={b.role} className={`rw-brick-row ${active ? 'active' : ''}`} onClick={() => onSelect(b.role)} aria-pressed={active}>
              <span className={`rw-shape-dot ${b.kind}`} />
              <span className="rw-brick-id"><strong>{b.code}</strong><small>{b.serial} · {b.tileId}</small></span>
              <span className="rw-brick-tags">
                <span className={`rw-tag ${b.glued ? 'rw-tag-glue' : 'rw-tag-ok'}`}>{b.glued ? '已胶接' : '未胶'}</span>
                <span className="rw-tag">抓 {b.grips.length} 边</span>
                <span className="rw-tag rw-tag-exit" title={b.exitId}>口 {b.exitId.replace('cell:', '→')}</span>
                {bridge && <span className="rw-tag rw-tag-bridge">桥</span>}
              </span>
            </button>
          );
        })}
        {selected && (
          <div className="rw-brick-detail">
            <div className="rw-detail-title">{selected.code} · {catalog[selected.kind].name}</div>
            <dl className="rw-facts">
              <dt>是否胶接</dt><dd>{selected.glued ? '是，拆出前须解胶' : '否'}</dd>
              <dt>可抓取边</dt><dd>{selected.grips.map(i => `e${i}（L=${selected.edges[i].length.toFixed(3)}）`).join('、')}</dd>
              <dt>唯一抽出口</dt><dd>{selected.exitId}{selected.exitId.startsWith('cell:') ? `（先拆 ${selected.exitId.slice(5)}）` : '（区域外部口）'}</dd>
              <dt>支撑桥角色</dt><dd>{job.bridges.filter(br => br.bridge === selected.role || br.carried === selected.role).map(br => `${br.code} ${br.bridge === selected.role ? '为拆桥侧' : '为承托侧'}`).join('；') || '无'}</dd>
              <dt>关联夹具</dt><dd>{job.fixtures.filter(f => (f.blocks.type === 'remove' && f.blocks.ref === selected.role) || selected.fixtureId === f.id).map(f => `${f.code} ${f.name}${f.removable ? '' : '（固定）'}`).join('；') || '无'}</dd>
            </dl>
          </div>
        )}
        {focus.kind === 'slot' && (
          <p className="rw-empty">当前焦点是终态槽位 {focus.slotId}；点击画布中的实际砖可查看其现场档案。</p>
        )}
      </div>
    </section>
  );
}
