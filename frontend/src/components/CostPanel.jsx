// Cost estimate & bill of quantities, measured live from the drawing.
import { useMemo, useState } from 'react'
import { Calculator, Download, Globe, RotateCcw, Sparkles } from 'lucide-react'
import { CURRENCIES, QUALITY, RATE_ITEMS, defaultRates, estimate, fmtQty, money, qtyUnit } from '../lib/estimate'
import { Head, Loading, Sources } from './Studios'

const CAT_COLORS = { Substructure: '#78716c', Frame: '#6366f1', Walls: '#f59e0b', Finishes: '#ec4899', Flooring: '#a16207', Openings: '#0ea5e9', Roof: '#ef4444', Services: '#14b8a6', Landscape: '#22c55e' }

function RateInput({ value, onChange }) {
  const [draft, setDraft] = useState(null)
  const shown = draft ?? (value >= 100 ? Math.round(value) : Math.round(value * 100) / 100)
  return (
    <input className="rate-input" inputMode="decimal" value={shown} aria-label="Rate"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { const v = parseFloat(`${draft}`.replace(/,/g, '')); if (draft !== null && Number.isFinite(v) && v >= 0) onChange(v); setDraft(null) }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setDraft(null); e.currentTarget.blur() } }} />
  )
}

export default function CostPanel({ drawing, config, setConfig, locationLabel, onAiRates, ai, aiLoading, aiError, onAsk, onCsv }) {
  const unit = drawing.settings?.units || 'm'
  const est = useMemo(() => estimate(drawing, config), [drawing, config])
  const defaults = useMemo(() => defaultRates(config.currency), [config.currency])
  const edited = Object.keys(RATE_ITEMS).filter((k) => Math.abs((config.rates?.[k] ?? defaults[k]) - defaults[k]) > 1e-9)
  const [areaLabel, areaF] = qtyUnit('m2', unit)
  const groups = useMemo(() => {
    const g = {}
    for (const l of est.lines) (g[l.category] ||= []).push(l)
    return Object.entries(g)
  }, [est])
  const setRate = (key, displayRate, f) => setConfig({ ...config, rates: { ...config.rates, [key]: displayRate * f } })
  const qf = QUALITY[config.quality] ?? 1

  return (
    <div className="studio cost-panel" data-testid="cost-panel">
      <Head icon={Calculator} color="#0d9488" title="Cost estimate" sub="A bill of quantities measured from your drawing and priced with editable rates. It updates as you design." />
      {!est.lines.length ? (
        <div className="empty-state"><p>Draw rooms, walls and landscaping, or ask the chat for a design. The estimate appears here.</p></div>
      ) : (
        <>
          <div className="card cost-hero">
            <small>Estimated total</small>
            <b data-testid="cost-total">{money(est.total, est.currency)}</b>
            <span className="muted small">{money(est.perArea / areaF, est.currency)} per {areaLabel} · {fmtQty(est.floorArea, 'm2', unit)} floor area</span>
            <div className="cost-bar">
              {Object.entries(est.categories).map(([c, v]) => <span key={c} style={{ width: `${(v / est.subtotal) * 100}%`, background: CAT_COLORS[c] }} title={`${c}: ${money(v, est.currency)}`} />)}
            </div>
            <div className="cost-legend">
              {Object.entries(est.categories).sort((a, b) => b[1] - a[1]).map(([c, v]) => (
                <span key={c}><i style={{ background: CAT_COLORS[c] }} />{c} <b>{Math.round((v / est.subtotal) * 100)}%</b></span>
              ))}
            </div>
          </div>

          <div className="cost-controls">
            <label>Currency
              <select value={config.currency} onChange={(e) => setConfig({ ...config, currency: e.target.value, rates: defaultRates(e.target.value) })}>
                {Object.entries(CURRENCIES).map(([k, c]) => <option key={k} value={k}>{k} ({c.symbol.trim()})</option>)}
              </select>
            </label>
            <div className="seg sm">
              {Object.keys(QUALITY).map((q) => <button key={q} className={config.quality === q ? 'on' : ''} onClick={() => setConfig({ ...config, quality: q })}>{q[0].toUpperCase() + q.slice(1)}</button>)}
            </div>
          </div>
          <div className="row">
            <button className="btn primary" onClick={onAiRates} disabled={aiLoading} title={locationLabel ? `Search the web for current rates in ${locationLabel}` : 'Set your location in Rules or Site first'}>
              <Globe size={14} /> {aiLoading ? 'Searching rates…' : `Local rates${locationLabel ? ` for ${locationLabel.split(',')[0]}` : ''}`}
            </button>
            <button className="btn" onClick={onCsv}><Download size={14} /> CSV</button>
            <button className="btn" onClick={() => onAsk(`My estimate is ${money(est.total, est.currency)} (${groups.map(([c]) => `${c} ${money(est.categories[c], est.currency, { compact: true })}`).join(', ')}). Suggest 5 concrete ways to cut the cost of this design without hurting quality, and offer to apply them.`)}><Sparkles size={14} /> Cut cost</button>
          </div>
          {aiLoading && <Loading text="Looking up current construction rates near you…" />}
          {aiError && <div className="error-box">{aiError}</div>}
          {ai && !aiLoading && (
            <div className="card small">
              <b>{Object.keys(ai.rates || {}).length} rates updated from the web</b>
              {ai.notes && <p className="muted">{ai.notes}</p>}
              {ai.warnings?.length > 0 && <details><summary>{ai.warnings.length} values rejected by validation</summary><ul>{ai.warnings.map((w) => <li key={w}>{w}</li>)}</ul></details>}
              <Sources sources={ai.sources} />
            </div>
          )}

          <table className="tbl boq" data-testid="boq">
            <thead><tr><th>Item · quantity × rate</th><th className="num">Amount</th></tr></thead>
            {groups.map(([cat, lines]) => (
              <tbody key={cat}>
                <tr className="boq-cat"><td><i style={{ background: CAT_COLORS[cat] }} />{cat}</td><td className="num">{money(est.categories[cat], est.currency, { compact: true })}</td></tr>
                {lines.map((l) => {
                  const [ul, f] = qtyUnit(l.unit, unit)
                  return (
                    <tr key={l.key} className={edited.includes(l.key) ? 'edited' : ''}>
                      <td>
                        <span className="boq-label">{l.label}</span>
                        <span className="boq-calc">{fmtQty(l.qty, l.unit, unit)} ×<RateInput value={(config.rates?.[l.key] ?? defaults[l.key]) / f} onChange={(v) => setRate(l.key, v, f)} /><small>/{ul}</small></span>
                      </td>
                      <td className="num">{money(l.amount, est.currency)}</td>
                    </tr>
                  )
                })}
              </tbody>
            ))}
            <tbody className="boq-totals">
              <tr><td>Subtotal{qf !== 1 ? ` (${config.quality} finish ×${qf})` : ''}</td><td className="num">{money(est.subtotal, est.currency)}</td></tr>
              {[['contingency', 'Contingency', est.contingency], ['fees', 'Design & supervision fees', est.fees], ['tax', 'Tax', est.tax]].map(([k, label, v]) => (
                <tr key={k}><td>{label}
                  <span className="boq-calc"><input className="rate-input pct" type="number" min="0" max="50" step="0.5" value={config[k]} aria-label={`${label} %`}
                    onChange={(e) => setConfig({ ...config, [k]: Math.max(0, Math.min(50, +e.target.value || 0)) })} /><small>%</small></span></td>
                  <td className="num">{money(v, est.currency)}</td></tr>
              ))}
              <tr className="grand"><td>Total</td><td className="num">{money(est.total, est.currency)}</td></tr>
            </tbody>
          </table>
          {edited.length > 0 && <button className="link" onClick={() => setConfig({ ...config, rates: defaultRates(config.currency) })}><RotateCcw size={12} /> Reset {edited.length} edited rate{edited.length > 1 ? 's' : ''}</button>}
          <p className="muted small">Indicative estimate: quantities are measured from the drawing, with allowances where the structure isn't designed yet. Get contractor quotes before committing.</p>
        </>
      )}
    </div>
  )
}
