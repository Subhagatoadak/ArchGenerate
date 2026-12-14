// Render studio: photorealistic pictures of the house, generated from the 3D model + specifications.
import { useEffect, useState } from 'react'
import { Camera, ChevronLeft, ChevronRight, Columns2, Download, ImagePlus, Loader2, RefreshCw, Sparkles, Trash2, X } from 'lucide-react'
import { ASPECTS, RENDER_VIEWS, SEASONS, TIMES, viewLabel } from '../lib/renders'

const cap = (s) => s[0].toUpperCase() + s.slice(1)

function Compare({ render }) {
  const [pos, setPos] = useState(50)
  return (
    <div className="cmp" onPointerMove={(e) => { if (e.buttons) { const r = e.currentTarget.getBoundingClientRect(); setPos(Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100))) } }}
      onPointerDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); setPos(((e.clientX - r.left) / r.width) * 100) }}>
      <img src={render.src} alt="" draggable={false} />
      <div className="cmp-ref" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}><img src={render.ref} alt="" draggable={false} /></div>
      <div className="cmp-bar" style={{ left: `${pos}%` }}><span><ChevronLeft size={14} /><ChevronRight size={14} /></span></div>
      <span className="cmp-tag l">3D model</span><span className="cmp-tag r">Photo</span>
    </div>
  )
}

function Lightbox({ list, index, onClose, onIndex, onDownload }) {
  const r = list[index]
  const [compare, setCompare] = useState(false)
  useEffect(() => {
    const k = (e) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') onIndex((index + 1) % list.length)
      if (e.key === 'ArrowLeft') onIndex((index - 1 + list.length) % list.length)
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [index, list.length, onClose, onIndex])
  if (!r) return null
  return (
    <div className="lightbox" onClick={onClose} data-testid="lightbox">
      <div className="lightbox-inner" onClick={(e) => e.stopPropagation()}>
        {compare && r.ref ? <Compare render={r} /> : <img src={r.src} alt={viewLabel(r)} />}
        <div className="lightbox-bar">
          <b>{viewLabel(r)}</b><span className="muted">{cap(r.time_of_day)} · {r.season}{r.style ? ` · ${r.style}` : ''}</span>
          <span className="grow" />
          {r.ref && <button className={compare ? 'on' : ''} onClick={() => setCompare((v) => !v)}><Columns2 size={14} /> Compare with 3D</button>}
          <button onClick={() => onDownload(r)}><Download size={14} /> Download</button>
          <button onClick={onClose}><X size={14} /></button>
        </div>
        {list.length > 1 && <>
          <button className="lb-nav l" onClick={() => onIndex((index - 1 + list.length) % list.length)}><ChevronLeft size={22} /></button>
          <button className="lb-nav r" onClick={() => onIndex((index + 1) % list.length)}><ChevronRight size={22} /></button>
        </>}
      </div>
    </div>
  )
}

export default function RenderStudio({ drawing, renders, jobs, onGenerate, onDelete, onRegenerate, onDownload, geminiOk, location }) {
  const rooms = drawing.elements.filter((e) => e.type === 'room' && !e.hidden)
  const [views, setViews] = useState(['corner', 'front', 'aerial'])
  const [interiors, setInteriors] = useState([])
  const [time, setTime] = useState('golden hour')
  const [season, setSeason] = useState('summer')
  const [aspect, setAspect] = useState('16:9')
  const [style, setStyle] = useState(drawing.settings?.style || '')
  const [extra, setExtra] = useState('')
  const [open, setOpen] = useState(null)
  const busy = jobs.some((j) => j.status === 'running' || j.status === 'queued')
  const n = views.length + interiors.length
  const toggle = (list, set, k) => set(list.includes(k) ? list.filter((x) => x !== k) : [...list, k])
  const hasDesign = rooms.length > 0 || drawing.elements.some((e) => e.type === 'wall')
  const pending = jobs.filter((j) => j.status !== 'done')

  return (
    <div className="render-studio" data-testid="render-studio">
      <aside className="rs-side">
        <div className="rs-head">
          <span className="studio-icon" style={{ background: '#f59e0b18', color: '#d97706' }}><Camera size={18} /></span>
          <div><h3>Photo studio</h3><p>Lifelike photos of your house from several angles, made by AI from your 3D model and specification.</p></div>
        </div>
        <label className="rs-label">Exterior views</label>
        <div className="chips">
          {RENDER_VIEWS.map((v) => <button key={v.key} title={v.hint} className={`chip ${views.includes(v.key) ? 'on' : ''}`} onClick={() => toggle(views, setViews, v.key)}>{v.label}</button>)}
        </div>
        {rooms.length > 0 && <>
          <label className="rs-label">Interiors</label>
          <div className="chips">
            {rooms.slice(0, 16).map((r) => <button key={r.id} className={`chip ${interiors.includes(r.id) ? 'on' : ''}`} onClick={() => toggle(interiors, setInteriors, r.id)}>{r.name || 'Room'}</button>)}
          </div>
        </>}
        <label className="rs-label">Light</label>
        <div className="seg sm wrap">
          {TIMES.map((t) => <button key={t} className={time === t ? 'on' : ''} onClick={() => setTime(t)}>{cap(t)}</button>)}
        </div>
        <div className="rs-row">
          <label className="rs-label">Season<select value={season} onChange={(e) => setSeason(e.target.value)}>{SEASONS.map((s) => <option key={s} value={s}>{cap(s)}</option>)}</select></label>
          <label className="rs-label">Shape<select value={aspect} onChange={(e) => setAspect(e.target.value)}>{ASPECTS.map((a) => <option key={a}>{a}</option>)}</select></label>
        </div>
        <label className="rs-label">Style <small>(optional)</small>
          <input value={style} onChange={(e) => setStyle(e.target.value)} maxLength={300} placeholder="e.g. modern tropical, Kerala, Scandinavian, Mediterranean" />
        </label>
        <label className="rs-label">Anything else <small>(optional)</small>
          <textarea value={extra} onChange={(e) => setExtra(e.target.value)} maxLength={500} rows={2} placeholder="e.g. wooden pergola over the terrace, rainy evening, neighbours' houses in the background" />
        </label>
        {location && <p className="muted tiny">Setting: {location}</p>}
        <button className="btn primary lg rs-go" disabled={!n || busy || !hasDesign || geminiOk === false}
          onClick={() => onGenerate({ views, interiors, time_of_day: time, season, aspect_ratio: aspect, style: style.trim(), extra: extra.trim() })}>
          {busy ? <><Loader2 size={15} className="spin" /> Creating photos…</> : <><Sparkles size={15} /> Create {n} photo{n === 1 ? '' : 's'}</>}
        </button>
        {!hasDesign && <p className="muted small">Design a house first, then come back to photograph it.</p>}
        {geminiOk === false && <p className="error-box small">Add GEMINI_API_KEY to backend/.env to create photos.</p>}
        <p className="muted tiny">Each photo takes about 10-40 seconds. The 3D model from the same angle (and the elevation drawing for facades) is sent as a guide, so the photo keeps your design's shape, windows and doors.</p>
      </aside>

      <section className="rs-gallery">
        {!renders.length && !pending.length && (
          <div className="rs-empty">
            <ImagePlus size={34} />
            <h3>No photos yet</h3>
            <p>Pick the views on the left and press <b>Create</b>. You can compare every photo with the 3D model it came from.</p>
          </div>
        )}
        <div className="rs-grid">
          {pending.map((j) => (
            <div key={j.id} className={`rs-card pending ${j.status}`}>
              {j.ref ? <img src={j.ref} alt="" className="rs-ref" /> : <div className="rs-ref" />}
              <div className="rs-pending-msg">
                {j.status === 'error' ? <><b>Couldn't create {j.label}</b><small>{j.error}</small><button className="btn sm" onClick={() => onRegenerate(j)}><RefreshCw size={13} /> Retry</button></>
                  : <><Loader2 size={20} className="spin" /><b>{j.status === 'queued' ? 'Waiting' : j.stage || 'Creating'}…</b><small>{j.label}</small></>}
              </div>
            </div>
          ))}
          {renders.map((r, i) => (
            <figure key={r.id} className="rs-card" data-testid="render-card">
              <img src={r.src} alt={viewLabel(r)} onClick={() => setOpen(i)} />
              <figcaption><b>{viewLabel(r)}</b><span>{cap(r.time_of_day)} · {r.season}</span></figcaption>
              <div className="rs-actions">
                <button title="Download" onClick={() => onDownload(r)}><Download size={14} /></button>
                <button title="Make another version" disabled={busy} onClick={() => onRegenerate(r)}><RefreshCw size={14} /></button>
                <button title="Delete" onClick={() => onDelete(r.id)}><Trash2 size={14} /></button>
              </div>
            </figure>
          ))}
        </div>
      </section>
      {open !== null && renders[open] && <Lightbox list={renders} index={open} onIndex={setOpen} onClose={() => setOpen(null)} onDownload={onDownload} />}
    </div>
  )
}
