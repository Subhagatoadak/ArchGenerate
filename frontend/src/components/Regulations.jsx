import { useState } from 'react'
import { Scale } from 'lucide-react'

const BUILDING_TYPES = [
  'Residential - single family house',
  'Residential - villa / bungalow',
  'Residential - apartment building',
  'Residential - row house / townhouse',
  'Commercial - shop / retail',
  'Commercial - office',
  'Hospitality - cafe / restaurant',
  'Hospitality - hotel / homestay',
  'Institutional - school',
  'Healthcare - clinic',
  'Industrial - warehouse / workshop',
  'Farmhouse / agricultural',
]

export default function Regulations({ location, setLocation, regulations, loading, error, onFetch, compliance, checking, onCheck, onShowIssue, onAsk }) {
  const [open, setOpen] = useState({})
  const set = (k) => (e) => setLocation({ ...location, [k]: e.target.value })

  return (
    <div className="regs">
      <div className="studio-head"><span className="studio-icon" style={{ background: '#10b98118', color: '#10b981' }}><Scale size={18} /></span><div><h3>Rules &amp; permits</h3><p>Tell me where you’ll build. Gemini searches the web for the building codes, zoning rules, permits and other legal requirements that apply there.</p></div></div>
      <form
        className="reg-form"
        onSubmit={(e) => { e.preventDefault(); onFetch(location) }}
      >
        <label className="field"><span>Country *</span><input required value={location.country} onChange={set('country')} placeholder="e.g. India" /></label>
        <label className="field"><span>State / province</span><input value={location.state} onChange={set('state')} placeholder="e.g. Karnataka" /></label>
        <label className="field"><span>City / municipality</span><input value={location.city} onChange={set('city')} placeholder="e.g. Bengaluru" /></label>
        <label className="field"><span>Building type</span>
          <select value={location.building_type} onChange={set('building_type')}>
            {BUILDING_TYPES.map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
        <div className="row">
          <label className="field"><span>Plot area</span><input value={location.plot_area} onChange={set('plot_area')} placeholder="e.g. 240 m²" /></label>
          <label className="field"><span>Floors</span><input value={location.floors} onChange={set('floors')} placeholder="e.g. G+1" /></label>
        </div>
        <button className="btn primary" disabled={loading || !location.country.trim()}>{loading ? 'Researching… (≈20-40 s)' : regulations ? 'Refresh regulations' : 'Find regulations'}</button>
      </form>
      {error && <div className="error-box">{error}</div>}

      {regulations && (
        <div className="reg-results">
          <div className="reg-summary">{regulations.summary}</div>

          {regulations.design_constraints?.length > 0 && (
            <div className="card">
              <h4>Design rules for your plan</h4>
              <ul>{regulations.design_constraints.map((c, i) => <li key={i}>{c}</li>)}</ul>
              <button className="btn ai wide" onClick={() => onAsk('Adjust my design so it follows the local design rules (setbacks, room sizes, ventilation). Explain what you changed.')}>Make my design follow these</button>
            </div>
          )}

          <div className="card">
            <h4>Check my plan</h4>
            <button className="btn primary" disabled={checking} onClick={onCheck}>{checking ? 'Checking…' : 'Run compliance check'}</button>
            {compliance && (
              <div className="compliance">
                <div className="score-row">
                  {compliance.score != null && <div className={`score ${compliance.score >= 80 ? 'good' : compliance.score >= 50 ? 'ok' : 'bad'}`}>{compliance.score}</div>}
                  <div>{compliance.overall}</div>
                </div>
                {compliance.issues.map((iss, i) => (
                  <div key={i} className={`issue ${iss.severity}`}>
                    <div className="issue-head"><span className="sev">{iss.severity}</span> {iss.rule}</div>
                    <div>{iss.finding}</div>
                    {iss.recommendation && <div className="muted">→ {iss.recommendation}</div>}
                    <div className="row">
                      {iss.element_ids?.length > 0 && <button className="link" onClick={() => onShowIssue(iss.element_ids)}>Show on plan</button>}
                      <button className="link" onClick={() => onAsk(`Fix this compliance issue: ${iss.rule} — ${iss.finding}. ${iss.recommendation}`)}>Fix it</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {regulations.categories.map((cat, ci) => (
            <div key={ci} className="card">
              <button className="acc" onClick={() => setOpen((o) => ({ ...o, [ci]: !o[ci] }))}>
                <span>{cat.name}</span><span className="muted">{cat.items.length} {open[ci] ? '▴' : '▾'}</span>
              </button>
              {open[ci] && cat.items.map((it, ii) => (
                <div key={ii} className="reg-item">
                  <div className="reg-title">
                    {it.reference_url ? <a href={it.reference_url} target="_blank" rel="noreferrer">{it.title}</a> : it.title}
                  </div>
                  <div className="muted small">{[it.instrument_type, it.authority].filter(Boolean).join(' · ')}</div>
                  {it.description && <div className="small">{it.description}</div>}
                  {it.key_requirements?.length > 0 && <ul className="small">{it.key_requirements.map((k, j) => <li key={j}>{k}</li>)}</ul>}
                </div>
              ))}
            </div>
          ))}

          {regulations.permits?.length > 0 && (
            <div className="card">
              <h4>Permits &amp; approvals you’ll need</h4>
              {regulations.permits.map((p, i) => (
                <div key={i} className="reg-item">
                  <div className="reg-title">{p.name}</div>
                  <div className="muted small">{[p.authority, p.when].filter(Boolean).join(' · ')}</div>
                  {p.documents?.length > 0 && <ul className="small">{p.documents.map((d, j) => <li key={j}>{d}</li>)}</ul>}
                </div>
              ))}
            </div>
          )}

          {regulations.sources?.length > 0 && (
            <div className="card">
              <h4>Sources</h4>
              <ul className="small sources">{regulations.sources.map((s, i) => <li key={i}><a href={s.uri} target="_blank" rel="noreferrer">{s.title || s.uri}</a></li>)}</ul>
            </div>
          )}
          <p className="disclaimer">{regulations.disclaimer}</p>
        </div>
      )}
    </div>
  )
}
