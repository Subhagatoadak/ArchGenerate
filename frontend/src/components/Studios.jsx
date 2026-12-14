import { useState } from 'react'
import { Building2, ClipboardList, Map as MapIcon, Sofa, Sparkles, Play, Download, RefreshCw, Search, CloudSun, MapPin, Thermometer, Snowflake, CloudRain, Wind, Zap, ShieldCheck, AlertTriangle, Info as InfoIcon, Magnet } from 'lucide-react'
import { AmenityIcon } from './icons'

export const Head = ({ icon: Icon, color, title, sub }) => (
  <div className="studio-head">
    <span className="studio-icon" style={{ background: `${color}18`, color }}><Icon size={18} /></span>
    <div><h3>{title}</h3>{sub && <p>{sub}</p>}</div>
  </div>
)
import { fmtDist, travel } from './MapView'

const ESSENTIAL = ['hospital', 'school', 'mall', 'fuel', 'transport', 'pharmacy', 'bank', 'park']

export function Loading({ text }) {
  return (
    <div className="loading-card">
      <div className="shimmer" /><div className="shimmer short" /><div className="shimmer" />
      <div className="muted small">{text}</div>
    </div>
  )
}

const List = ({ items, cls = '' }) => (items?.length ? <ul className={`small ${cls}`}>{items.map((t, i) => <li key={i}>{typeof t === 'string' ? t : JSON.stringify(t)}</li>)}</ul> : null)

export function Sources({ sources }) {
  if (!sources?.length) return null
  return (
    <details className="card sources-card">
      <summary>{sources.length} web sources</summary>
      <ul className="small sources">{sources.map((s, i) => <li key={i}><a href={s.uri} target="_blank" rel="noreferrer">{s.title || s.uri}</a></li>)}</ul>
    </details>
  )
}

export function Ring({ value, label }) {
  const r = 30, c = 2 * Math.PI * r
  const color = value >= 70 ? '#1f9d55' : value >= 45 ? '#d99a00' : '#d93a3f'
  return (
    <div className="ring">
      <svg width="80" height="80" viewBox="0 0 80 80">
        <circle cx="40" cy="40" r={r} stroke="#e8ecf2" strokeWidth="8" fill="none" />
        <circle cx="40" cy="40" r={r} stroke={color} strokeWidth="8" fill="none" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} transform="rotate(-90 40 40)" className="ring-anim" />
        <text x="40" y="46" textAnchor="middle" fontSize="18" fontWeight="700" fill={color}>{value}</text>
      </svg>
      <span className="small muted">{label}</span>
    </div>
  )
}

// ======================================================================= Site
export function SitePanel({ site, onOpenMap, nearby, nearbyLoading, onFindNearby, analysis, analysisLoading, onAnalyse, activeCategory, setActiveCategory, onAsk, error }) {
  const essentials = (nearby || []).filter((c) => ESSENTIAL.includes(c.key))
  const score = essentials.length
    ? Math.round((essentials.reduce((a, c) => a + (c.items[0] ? Math.max(0, 1 - c.items[0].distance_m / 6000) : 0), 0) / essentials.length) * 100)
    : null
  const a = analysis?.report
  return (
    <div className="studio">
      <Head icon={MapIcon} color="#0ea5e9" title="Site & neighbourhood" sub="Location, nearby places, climate and risks" />
      {!site ? (
        <div className="empty-state">
          <p>Put your plot on the map to see what's around it: hospitals, schools, malls, petrol pumps, transport, and the site's climate and soil risks.</p>
          <button className="btn primary lg" onClick={onOpenMap}><MapPin size={16} /> Choose location on map</button>
          <p className="muted small">Or tell the chat: “my plot is near Indiranagar, Bengaluru”</p>
        </div>
      ) : (
        <>
          <div className="card site-card">
            <div className="small muted">Your plot</div>
            <div className="site-addr">{site.address}</div>
            <div className="muted small">{site.lat.toFixed(5)}, {site.lon.toFixed(5)}</div>
            <div className="row">
              <button className="btn" onClick={onOpenMap}><MapIcon size={14} /> Map</button>
              <button className="btn primary" disabled={nearbyLoading} onClick={onFindNearby}>{nearbyLoading ? 'Searching…' : <><Search size={14} /> Nearby</>}</button>
              <button className="btn primary" disabled={analysisLoading} onClick={onAnalyse}>{analysisLoading ? 'Analysing…' : <><CloudSun size={14} /> Analyse</>}</button>
            </div>
          </div>
          {error && <div className="error-box">{error}</div>}
          {nearbyLoading && <Loading text="Scanning OpenStreetMap around your plot…" />}
          {nearby && !nearbyLoading && (
            <div className="card">
              <div className="row between">
                <h4>What's nearby</h4>
                {score !== null && <Ring value={score} label="Convenience" />}
              </div>
              <div className="amenities">
                {nearby.map((c) => (
                  <button key={c.key} className={`amenity ${activeCategory === c.key ? 'on' : ''}`} onClick={() => { setActiveCategory(activeCategory === c.key ? null : c.key); onOpenMap() }}>
                    <AmenityIcon k={c.key} />
                    <span className="am-body">
                      <b>{c.label}</b>
                      {c.items[0]
                        ? <span className="small">{c.items[0].name} · <b>{fmtDist(c.items[0].distance_m)}</b> {c.items[0].direction} · {travel(c.items[0].distance_m)}</span>
                        : <span className="small muted">none within {fmtDist(c.radius_m)}</span>}
                    </span>
                    <span className="am-count">{c.count}</span>
                  </button>
                ))}
              </div>
              <button className="btn ai wide" onClick={() => onAsk('Summarise my neighbourhood: is it good for a family home? What is close and what is missing?')}>Ask AI what this means for my home</button>
            </div>
          )}
          {analysisLoading && <Loading text="Researching climate, soil, flood & seismic risk…" />}
          {a && !analysisLoading && (
            <div className="card">
              <h4>Site analysis</h4>
              <p className="small">{a.summary}</p>
              {a.climate && (
                <div className="climate">
                  <div><Thermometer size={16} color="#ef4444" /><b>{a.climate.summer_max_c ?? '–'}°</b><small>summer max</small></div>
                  <div><Snowflake size={16} color="#0ea5e9" /><b>{a.climate.winter_min_c ?? '–'}°</b><small>winter min</small></div>
                  <div><CloudRain size={16} color="#6366f1" /><b>{a.climate.annual_rainfall_mm ?? '–'}</b><small>mm rain/yr</small></div>
                  <div><Wind size={16} color="#14b8a6" /><b className="tiny">{(a.climate.prevailing_wind || '–').slice(0, 18)}</b><small>wind</small></div>
                </div>
              )}
              {a.risks?.length > 0 && (
                <div className="risks">
                  {a.risks.map((r, i) => (
                    <div key={i} className={`risk ${r.level}`} title={`${r.details || ''}\n→ ${r.mitigation || ''}`}>
                      <b>{r.name}</b><span>{r.level}</span>
                    </div>
                  ))}
                </div>
              )}
              {a.soil && <div className="small"><b>Soil:</b> {a.soil.likely_type} · {a.soil.bearing_capacity} — {a.soil.recommendation}</div>}
              {a.sun_and_orientation?.length > 0 && <><h5>Orientation</h5><List items={a.sun_and_orientation} /></>}
              {a.design_recommendations?.length > 0 && <><h5>Design for this site</h5><List items={a.design_recommendations} /></>}
              {a.local_building_practices?.length > 0 && <><h5>Local practice</h5><List items={a.local_building_practices} /></>}
              <button className="btn ai wide" onClick={() => onAsk('Adapt my design to the site analysis: orientation, ventilation, shading and the risks you found.')}>Adapt my design to this site</button>
              <Sources sources={analysis.sources} />
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ======================================================================= Structure
function StructureCheck({ check, onShowIds, onAsk }) {
  if (!check || !check.stats.columns && !check.stats.beams) return null
  const { stats, issues } = check
  const bad = issues.filter((i) => i.level !== 'info')
  return (
    <div className={`card check-card ${bad.length ? 'warn' : 'ok'}`}>
      <h4>{bad.length ? <AlertTriangle size={15} /> : <ShieldCheck size={15} />} Structure check {bad.length ? `· ${bad.length} to fix` : '· looks good'}</h4>
      <div className="mini-stats">
        <span><b>{stats.columns}</b> columns</span><span><b>{stats.beams}</b> beams</span><span><b>{stats.footings}</b> footings</span><span><b>{stats.maxSpan.toFixed(1)} m</b> max span</span>
      </div>
      {issues.slice(0, 8).map((i, k) => (
        <div key={k} className={`issue ${i.level === 'error' ? 'violation' : i.level}`}>
          <div>{i.level === 'info' ? <InfoIcon size={12} /> : <AlertTriangle size={12} />} {i.text}</div>
          <div className="row">
            {i.ids.length > 0 && <button className="link" onClick={() => onShowIds(i.ids)}>Show</button>}
            <button className="link" onClick={() => onAsk(`Fix this structural issue: ${i.text}`)}>Fix it with AI</button>
          </div>
        </div>
      ))}
      {issues.length > 8 && <p className="muted small">and {issues.length - 8} more</p>}
    </div>
  )
}

export function StructurePanel({ result, loading, error, onRun, showStructure, onToggle, onAsk, hasRooms, onAuto, check, keepAligned, onToggleAligned, onShowIds }) {
  const r = result?.report
  return (
    <div className="studio">
      <Head icon={Building2} color="#6366f1" title="Structural design" sub="Foundations, columns, beams and slabs sized for your site's soil, earthquakes and wind, then drawn on your plan." />
      <div className="row">
        <button className="btn primary lg" disabled={loading || !hasRooms} onClick={onRun}>{loading ? 'Engineering…' : result ? '↻ Redesign with AI' : 'Design it with AI'}</button>
        <button className="btn" disabled={!hasRooms} onClick={onAuto} title="Instant: columns at corners & junctions (max 4.5 m apart), beams along walls, footings below"><Zap size={14} /> Instant frame</button>
      </div>
      <div className="row">
        <button className={showStructure ? 'on' : ''} onClick={onToggle}>{showStructure ? 'Hide' : 'Show'} structure</button>
        <button className={keepAligned ? 'on' : ''} onClick={onToggleAligned} title="When you move or resize rooms and walls, columns, beams and footings on them move too">
          <Magnet size={14} /> {keepAligned ? 'Staying aligned' : 'Alignment off'}
        </button>
      </div>
      {!hasRooms && <p className="muted small">Add rooms first, or ask the chat to design a building.</p>}
      <StructureCheck check={check} onShowIds={onShowIds} onAsk={onAsk} />
      {error && <div className="error-box">{error}</div>}
      {loading && <Loading text="Checking codes, loads and soil; placing columns, beams and footings…" />}
      {r && !loading && (
        <>
          <div className="card hero-card">
            <div className="badge">{r.system}</div>
            <p className="small">{r.summary}</p>
          </div>
          {r.foundation && (
            <div className="card">
              <h4>Foundation</h4>
              <div className="kv"><span>Type</span><b>{r.foundation.type}</b></div>
              <div className="kv"><span>Depth</span><b>{r.foundation.depth_m} m</b></div>
              <div className="kv"><span>Typical size</span><b>{r.foundation.typical_size}</b></div>
              <p className="small muted">{r.foundation.reasoning}</p>
            </div>
          )}
          {r.members?.length > 0 && (
            <div className="card">
              <h4>Members &amp; reinforcement</h4>
              <table className="tbl"><thead><tr><th>Member</th><th>Size</th><th>Steel</th></tr></thead>
                <tbody>{r.members.map((m, i) => <tr key={i} title={m.notes}><td>{m.member}{m.count ? ` ×${m.count}` : ''}</td><td>{m.size}</td><td>{m.reinforcement}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          {r.materials?.length > 0 && (
            <div className="card">
              <h4>Materials</h4>
              {r.materials.map((m, i) => <div key={i} className="kv"><span>{m.item}</span><b>{m.spec}</b></div>)}
            </div>
          )}
          {r.design_basis && (
            <details className="card"><summary>Design basis &amp; loads</summary>
              <List items={r.design_basis.codes} />
              {r.design_basis.loads && Object.entries(r.design_basis.loads).map(([k, v]) => <div key={k} className="kv"><span>{k}</span><b>{v}</b></div>)}
              {r.design_basis.assumed_soil_bearing && <div className="kv"><span>Soil bearing</span><b>{r.design_basis.assumed_soil_bearing}</b></div>}
            </details>
          )}
          {r.strength_tips?.length > 0 && <div className="card"><h4>How to make it strong</h4><List items={r.strength_tips} /></div>}
          {r.earthquake_wind_measures?.length > 0 && <div className="card"><h4>Earthquake &amp; wind</h4><List items={r.earthquake_wind_measures} /></div>}
          {r.warnings?.length > 0 && <div className="disclaimer"><b>Verify:</b><List items={r.warnings} /></div>}
          <button className="btn ai wide" onClick={() => onAsk('Explain my structural design simply: why these sizes, and what would happen if I skipped any of it?')}>Explain it to me simply</button>
          <Sources sources={result.sources} />
          <p className="disclaimer">Preliminary AI design for planning and estimates only. A licensed structural engineer must check and sign the final design.</p>
        </>
      )}
    </div>
  )
}

// ======================================================================= Build guide
const money = (n, cur) => {
  if (typeof n !== 'number') return n ?? '–'
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur || 'USD', maximumFractionDigits: 0 }).format(n) } catch { return `${cur || ''} ${Math.round(n).toLocaleString()}` }
}

export function guideMarkdown(r, name) {
  if (!r) return ''
  const L = [`# How to build: ${name}`, '', r.overview || '', '']
  if (r.cost_estimate) L.push(`**Estimated cost:** ${money(r.cost_estimate.low, r.cost_estimate.currency)} – ${money(r.cost_estimate.high, r.cost_estimate.currency)} (${r.cost_estimate.per_m2 || ''})`, '', `_${r.cost_estimate.basis || ''}_`, '')
  if (r.timeline_weeks) L.push(`**Timeline:** about ${r.timeline_weeks} weeks`, '')
  for (const p of r.phases || []) {
    L.push(`## ${p.name} (${p.duration_weeks} wk)`, '')
    for (const [title, key] of [['Steps', 'steps'], ['Materials', 'materials'], ['Quality checks', 'quality_checks'], ['Tips', 'tips']]) {
      if (p[key]?.length) L.push(`**${title}**`, ...p[key].map((x) => `- ${x}`), '')
    }
  }
  if (r.materials_estimate?.length) {
    L.push('## Materials estimate', '', '| Item | Qty | Unit | Est. cost |', '|---|---|---|---|')
    r.materials_estimate.forEach((m) => L.push(`| ${m.item} | ${m.quantity} | ${m.unit} | ${m.est_cost} |`))
    L.push('')
  }
  for (const [title, key] of [['Strength & durability', 'strength_and_durability'], ['Safety', 'safety'], ['Money-saving tips', 'money_saving_tips']]) {
    if (r[key]?.length) L.push(`## ${title}`, ...r[key].map((x) => `- ${x}`), '')
  }
  return L.join('\n')
}

export function BuildPanel({ result, loading, error, onRun, onAnimate, onDownload, onAsk, hasDesign }) {
  const [open, setOpen] = useState(0)
  const r = result?.report
  const total = r?.phases?.reduce((a, p) => a + (+p.duration_weeks || 0), 0) || 1
  let acc = 0
  return (
    <div className="studio">
      <Head icon={ClipboardList} color="#f59e0b" title="How to build it" sub="Step-by-step guide with local costs, a timeline, materials and tips for building it strong." />
      <div className="row">
        <button className="btn primary lg" disabled={loading || !hasDesign} onClick={onRun}>{loading ? 'Planning…' : result ? '↻ Regenerate' : 'Create build guide'}</button>
        <button className="btn" onClick={onAnimate} disabled={!hasDesign}><Play size={14} /> Watch it being built</button>
      </div>
      {error && <div className="error-box">{error}</div>}
      {loading && <Loading text="Pricing materials locally and sequencing the work…" />}
      {r && !loading && (
        <>
          <div className="card hero-card">
            <p className="small">{r.overview}</p>
            <div className="stats">
              <div><b>{r.cost_estimate ? `${money(r.cost_estimate.low, r.cost_estimate.currency)}` : '–'}</b><span>to {r.cost_estimate ? money(r.cost_estimate.high, r.cost_estimate.currency) : '–'}</span></div>
              <div><b>{r.timeline_weeks ?? '–'}</b><span>weeks</span></div>
              <div><b>{r.built_up_area_m2 ?? '–'}</b><span>m² built</span></div>
            </div>
            {r.cost_estimate?.basis && <div className="muted tiny">{r.cost_estimate.basis}</div>}
          </div>
          <div className="card">
            <h4>Timeline</h4>
            <div className="gantt">
              {r.phases?.map((p, i) => {
                const left = (acc / total) * 100
                acc += +p.duration_weeks || 0
                return (
                  <button key={i} className={`gantt-row ${open === i ? 'on' : ''}`} onClick={() => setOpen(open === i ? -1 : i)}>
                    <span className="gantt-label">{p.name}</span>
                    <span className="gantt-track"><span className="gantt-bar" style={{ left: `${left}%`, width: `${Math.max(2, ((+p.duration_weeks || 0) / total) * 100)}%`, animationDelay: `${i * 80}ms` }} /></span>
                    <span className="gantt-wk">{p.duration_weeks}w</span>
                  </button>
                )
              })}
            </div>
          </div>
          {r.phases?.[open] && (
            <div className="card phase">
              <h4>{r.phases[open].name}</h4>
              <h5>Steps</h5><List items={r.phases[open].steps} cls="steps" />
              {r.phases[open].materials?.length > 0 && <><h5>Materials</h5><List items={r.phases[open].materials} /></>}
              {r.phases[open].quality_checks?.length > 0 && <><h5>Check before moving on</h5><List items={r.phases[open].quality_checks} /></>}
              {r.phases[open].tips?.length > 0 && <><h5>Tips</h5><List items={r.phases[open].tips} /></>}
            </div>
          )}
          {r.materials_estimate?.length > 0 && (
            <details className="card" open><summary>Materials estimate</summary>
              <table className="tbl"><thead><tr><th>Item</th><th>Qty</th><th>Cost</th></tr></thead>
                <tbody>{r.materials_estimate.map((m, i) => <tr key={i} title={m.notes}><td>{m.item}</td><td>{m.quantity} {m.unit}</td><td>{m.est_cost}</td></tr>)}</tbody>
              </table>
            </details>
          )}
          {r.team?.length > 0 && <details className="card"><summary>Who you'll need</summary>{r.team.map((t, i) => <div key={i} className="kv"><span>{t.role}</span><b>{t.when}</b></div>)}</details>}
          {r.strength_and_durability?.length > 0 && <details className="card"><summary>Strength &amp; durability</summary><List items={r.strength_and_durability} /></details>}
          {r.safety?.length > 0 && <details className="card"><summary>Safety</summary><List items={r.safety} /></details>}
          {r.money_saving_tips?.length > 0 && <details className="card"><summary>Money-saving tips</summary><List items={r.money_saving_tips} /></details>}
          {r.local_suppliers?.length > 0 && (
            <details className="card"><summary>Local suppliers</summary>
              {r.local_suppliers.map((s, i) => <div key={i} className="kv"><span>{s.type}</span>{s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.name}</a> : <b>{s.name}</b>}</div>)}
            </details>
          )}
          <div className="row">
            <button className="btn" onClick={onDownload}><Download size={14} /> Download (.md)</button>
            <button className="btn ai" onClick={() => onAsk('What should I do first this week to start building? Give me a simple checklist.')}>What do I do first?</button>
          </div>
          <Sources sources={result.sources} />
        </>
      )}
    </div>
  )
}

// ======================================================================= Interior
const STYLES = [
  ['Modern warm', ''], ['Scandinavian', ''], ['Japandi', ''], ['Industrial', ''], ['Bohemian', ''],
  ['Traditional Indian', ''], ['Mediterranean', ''], ['Minimalist', '◻️'], ['Luxury', ''], ['Tropical', ''],
  ['Mid-century modern', ''], ['Farmhouse', ''],
]

export function InteriorPanel({ rooms, selectedRoomIds, result, loading, error, onRun, onAsk }) {
  const [style, setStyle] = useState('Modern warm')
  const [budget, setBudget] = useState('Mid-range')
  const [scope, setScope] = useState('all')
  const r = result?.report
  const ids = scope === 'selected' ? selectedRoomIds : []
  return (
    <div className="studio">
      <Head icon={Sofa} color="#a855f7" title="Interior design" sub="Pick a style: furniture, colours and finishes, plus local shops to buy from." />
      <div className="styles">
        {STYLES.map(([s, icon]) => (
          <button key={s} className={`style ${style === s ? 'on' : ''}`} onClick={() => setStyle(s)}><span>{icon}</span>{s}</button>
        ))}
      </div>
      <div className="row">
        <label className="field"><span>Budget</span>
          <select value={budget} onChange={(e) => setBudget(e.target.value)}>
            <option>Budget-friendly</option><option>Mid-range</option><option>Premium</option><option>Luxury</option>
          </select>
        </label>
        <label className="field"><span>Rooms</span>
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="all">All rooms ({rooms.length})</option>
            <option value="selected" disabled={!selectedRoomIds.length}>Selected ({selectedRoomIds.length})</option>
          </select>
        </label>
      </div>
      <button className="btn primary lg wide" disabled={loading || !rooms.length} onClick={() => onRun({ style, budget, room_ids: ids })}>
        {loading ? 'Designing interiors…' : `Design in ${style} style`}
      </button>
      {error && <div className="error-box">{error}</div>}
      {loading && <Loading text="Choosing palettes, furniture and local stores…" />}
      {r && !loading && (
        <>
          <div className="card hero-card"><p className="small">{r.concept}</p>
            {r.palette?.length > 0 && (
              <div className="palette">{r.palette.map((p, i) => (
                <div key={i} className="swatch" title={`${p.name}: ${p.use}`}><span style={{ background: p.hex }} /><small>{p.name}</small></div>
              ))}</div>
            )}
          </div>
          {r.rooms?.map((rm, i) => (
            <details key={i} className="card" open={i === 0}>
              <summary>{rm.name} <span className="muted small">{rm.mood}</span></summary>
              <List items={rm.ideas} />
              {rm.materials?.length > 0 && <><h5>Materials</h5><List items={rm.materials} /></>}
              {rm.lighting?.length > 0 && <><h5>Lighting</h5><List items={rm.lighting} /></>}
              {rm.furniture?.length > 0 && <><h5>Furniture</h5><List items={rm.furniture} /></>}
            </details>
          ))}
          {r.shopping_list?.length > 0 && (
            <div className="card"><h4>Shopping list (local)</h4>
              <table className="tbl"><thead><tr><th>Item</th><th>Where</th><th>Price</th></tr></thead>
                <tbody>{r.shopping_list.map((s, i) => <tr key={i}><td>{s.item}</td><td>{s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.store}</a> : s.store}</td><td>{s.price_range}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          <button className="btn ai wide" onClick={() => onAsk('Show me the interiors: switch to 3D walkthrough')}>Walk through it in 3D</button>
          <Sources sources={result.sources} />
        </>
      )}
    </div>
  )
}
