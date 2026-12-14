// Review: offline design checks (with one-click fixes) and named versions you can compare.
import { useMemo, useState } from 'react'
import { AlertOctagon, AlertTriangle, ArrowRight, Eye, GitCompare, History, Info, RotateCcw, Save, ShieldCheck, Sparkles, Trash2, Wand2 } from 'lucide-react'
import { designChecks } from '../lib/checks'
import { diffDrawings, labelOf } from '../lib/versions'
import { fmtArea } from '../lib/units'
import { Head, Ring } from './Studios'

const SEV = { error: [AlertOctagon, 'Must fix'], warn: [AlertTriangle, 'Worth fixing'], info: [Info, 'Note'] }

function Checks({ drawing, onShowIds, onFix, onAsk }) {
  const r = useMemo(() => designChecks(drawing), [drawing])
  const [open, setOpen] = useState({ error: true, warn: true, info: false })
  if (r.score === null) return <div className="empty-state"><p>Add rooms to check room sizes, daylight, doors, stairs and layout.</p></div>
  const fixes = r.items.filter((i) => i.fix)
  return (
    <div className="checks" data-testid="design-checks">
      <div className="card check-hero">
        <Ring value={r.score} label="Design score" />
        <div>
          <b>{r.items.length ? `${r.items.length} thing${r.items.length > 1 ? 's' : ''} to look at` : 'Everything checks out'}</b>
          <span className="muted small">{r.counts.error} must fix · {r.counts.warn} worth fixing · {r.counts.info} notes</span>
          <div className="row">
            {fixes.length > 0 && <button className="btn primary sm" onClick={() => onFix(fixes.flatMap((f) => f.fix.operations), `Applied ${fixes.length} design fix${fixes.length > 1 ? 'es' : ''}`)}><Wand2 size={13} /> Fix {fixes.length} automatically</button>}
            {r.items.length > 0 && <button className="btn sm" onClick={() => onAsk(`Fix these design issues in my plan: ${r.items.filter((i) => i.severity !== 'info').slice(0, 8).map((i) => `${i.title} (${i.detail})`).join('; ')}`)}><Sparkles size={13} /> Ask AI to fix</button>}
          </div>
        </div>
      </div>
      {['error', 'warn', 'info'].map((sev) => {
        const list = r.items.filter((i) => i.severity === sev)
        if (!list.length) return null
        const [Icon, label] = SEV[sev]
        return (
          <div key={sev} className={`check-group ${sev}`}>
            <button className="check-group-head" onClick={() => setOpen((o) => ({ ...o, [sev]: !o[sev] }))}><Icon size={14} /> {label} <span className="count">{list.length}</span></button>
            {open[sev] && list.map((it) => (
              <div key={it.id} className="check-item">
                <div><b>{it.title}</b><small>{it.category} · {it.detail}</small></div>
                <div className="check-actions">
                  {it.ids.length > 0 && <button title="Show on plan" onClick={() => onShowIds(it.ids)}><Eye size={13} /></button>}
                  {it.fix && <button className="fix" onClick={() => onFix(it.fix.operations, it.fix.label)}>{it.fix.label}</button>}
                </div>
              </div>
            ))}
          </div>
        )
      })}
      <p className="muted small">Good-practice checks for homes (room sizes, 10% daylight, door widths, stair risers). Your local code may differ: see the <b>Rules</b> tab for an AI compliance check.</p>
    </div>
  )
}

function Diff({ older, newer, unit, onShowIds }) {
  const d = useMemo(() => diffDrawings(older, newer), [older, newer])
  if (d.empty) return <p className="muted small">No differences.</p>
  const [a0, a1] = d.stats.area
  const delta = a1 - a0
  const row = (sign, el, extra) => (
    <li key={`${sign}${el.id}`} className={`diff-${sign === '+' ? 'add' : sign === '-' ? 'del' : 'mod'}`}>
      <span className="diff-sign">{sign}</span><span>{labelOf(el)} <small className="muted">{el.type}{extra ? ` · ${extra}` : ''}</small></span>
    </li>
  )
  return (
    <div className="diff" data-testid="version-diff">
      <div className="diff-stats">
        <span><b>{fmtArea(a1, unit)}</b> floor area <em className={delta > 0 ? 'up' : delta < 0 ? 'down' : ''}>{delta > 0 ? '+' : ''}{fmtArea(delta, unit)}</em></span>
        <span><b>{d.stats.rooms[1]}</b> rooms {d.stats.rooms[1] !== d.stats.rooms[0] && <em>was {d.stats.rooms[0]}</em>}</span>
      </div>
      <ul className="diff-list">
        {d.renamed && <li className="diff-mod"><span className="diff-sign">~</span><span>Renamed “{d.renamed[0]}” → “{d.renamed[1]}”</span></li>}
        {d.added.map((e) => row('+', e))}
        {d.removed.map((e) => row('-', e))}
        {d.changed.map((c) => row('~', c.el, c.fields.slice(0, 4).join(', ')))}
        {d.settings.length > 0 && <li className="diff-mod"><span className="diff-sign">~</span><span>Settings <small className="muted">{d.settings.slice(0, 5).join(', ')}</small></span></li>}
      </ul>
      {(d.added.length > 0 || d.changed.length > 0) && <button className="btn sm" onClick={() => onShowIds([...d.added, ...d.changed.map((c) => c.el)].map((e) => e.id))}><Eye size={13} /> Highlight changes</button>}
    </div>
  )
}

function Versions({ drawing, versions, onSave, onRestore, onDelete, onShowIds }) {
  const [name, setName] = useState('')
  const [compare, setCompare] = useState(null)
  const unit = drawing.settings?.units || 'm'
  return (
    <div className="versions" data-testid="versions">
      <form className="row" onSubmit={(e) => { e.preventDefault(); onSave(name); setName('') }}>
        <input placeholder="Name this version, e.g. “Before client review”" value={name} onChange={(e) => setName(e.target.value)} aria-label="Version name" />
        <button className="btn primary" type="submit"><Save size={14} /> Save</button>
      </form>
      {!versions.length && <p className="muted small">Save versions to try ideas safely, compare them, and go back at any time. Versions stay in this browser.</p>}
      {versions.map((v) => (
        <div key={v.id} className={`version ${compare === v.id ? 'open' : ''}`}>
          <div className="version-row">
            <History size={14} />
            <div><b>{v.name}</b><small>{new Date(v.at).toLocaleString()} · {v.drawing.elements.length} items</small></div>
            <button title="Compare with current design" className={compare === v.id ? 'on' : ''} onClick={() => setCompare(compare === v.id ? null : v.id)}><GitCompare size={13} /></button>
            <button title="Restore this version (undo-able)" onClick={() => onRestore(v)}><RotateCcw size={13} /></button>
            <button title="Delete version" onClick={() => onDelete(v.id)}><Trash2 size={13} /></button>
          </div>
          {compare === v.id && (
            <>
              <div className="diff-head small muted">{v.name} <ArrowRight size={11} /> current design</div>
              <Diff older={v.drawing} newer={drawing} unit={unit} onShowIds={onShowIds} />
            </>
          )}
        </div>
      ))}
    </div>
  )
}

export default function ReviewPanel(props) {
  const [tab, setTab] = useState('checks')
  return (
    <div className="studio">
      <Head icon={ShieldCheck} color="#7c3aed" title="Review" sub="Instant design checks with one-click fixes, and saved versions you can compare and restore." />
      <div className="seg sm full">
        <button className={tab === 'checks' ? 'on' : ''} onClick={() => setTab('checks')}>Design checks</button>
        <button className={tab === 'versions' ? 'on' : ''} onClick={() => setTab('versions')}>Versions{props.versions.length ? ` (${props.versions.length})` : ''}</button>
      </div>
      {tab === 'checks' ? <Checks {...props} /> : <Versions {...props} />}
    </div>
  )
}
