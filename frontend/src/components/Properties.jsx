import { useEffect, useRef, useState } from 'react'
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalDistributeCenter, AlignStartHorizontal,
  AlignStartVertical, AlignVerticalDistributeCenter, Braces, Copy, Eye, EyeOff, Lock, LockOpen, RotateCw, Trash2,
} from 'lucide-react'
import { DEFAULT_SETTINGS, FLOOR_COLORS, FURNITURE_KINDS, PATH_COLORS, area, describe, fmt, num } from '../lib/drawing'
import { bulkFields, commonValue } from '../lib/editing'
import { ROOF_TEXTURE, WALL_TEXTURE } from '../lib/textures'
import { UNITS, UNIT_KEYS, fmtArea, fmtInput, fmtLen, parseLen, unitsOf } from '../lib/units'
import { checkValue, fieldRange, settingSchema, validateChange, validateDrawing, validateElement } from '../lib/validate'

const TREE_KINDS = ['deciduous', 'conifer', 'palm', 'fruit', 'flowering']
const SELECTS = {
  floor: Object.keys(FLOOR_COLORS),
  material: Object.keys(PATH_COLORS),
  wall_material: ['', ...Object.keys(WALL_TEXTURE)],
  swing: ['left', 'right'],
  roof: ['', 'flat', 'gable', 'none'],
}
const COLOR_KEYS = ['color', 'wall_color']
const TEXT_KEYS = ['name', 'text', 'label', 'plants', 'tag', 'notes']
const LABELS = {
  w: 'Width', h: 'Depth', x: 'X', y: 'Y', x1: 'Start X', y1: 'Start Y', x2: 'End X', y2: 'End Y', rotation: 'Rotation (°)',
  radius: 'Radius', height: 'Height', width: 'Width', thickness: 'Thickness', level: 'Floor (0 = ground)', sill: 'Sill height',
  steps: 'Steps', size: 'Text size', wall_color: 'Wall colour', color: 'Colour', depth: 'Depth', tag: 'Mark', wall_material: 'Wall material', notes: 'Notes',
}
const LENGTH_KEYS = new Set(['x', 'y', 'w', 'h', 'x1', 'y1', 'x2', 'y2', 'radius', 'height', 'width', 'thickness', 'sill', 'size', 'depth'])
const HINT = 'Try 4.5, 450cm, 4500mm or 14\'9"'

/** Text input that understands any unit ("12'6\"", "350cm") and validates on commit. */
export function LengthInput({ value, unit, onCommit, validate, placeholder, ariaLabel }) {
  const shown = value === undefined || value === null || value === '' ? '' : fmtInput(num(value), unit)
  const [text, setText] = useState(shown)
  const [err, setErr] = useState('')
  const focus = useRef(false)
  // follow outside changes (undo, drag, AI) unless the user is typing
  useEffect(() => { if (!focus.current) { setText(shown); setErr('') } }, [shown])
  const commit = () => {
    if (text.trim() === '') { setErr(''); onCommit(undefined); return }
    const m = parseLen(text, unit)
    if (!Number.isFinite(m)) { setErr(`Couldn't read "${text}". ${HINT}`); return }
    const v = Math.round(m * 10000) / 10000
    const e = validate ? validate(v) : null
    if (e) { setErr(e); return }
    setErr('')
    onCommit(v)
    setText(fmtInput(v, unit))
  }
  return (
    <>
      <input type="text" inputMode="decimal" className={`len-input${err ? ' invalid' : ''}`} value={text} placeholder={placeholder} aria-label={ariaLabel}
        aria-invalid={!!err} onFocus={() => { focus.current = true }} onBlur={() => { focus.current = false; commit() }}
        onChange={(e) => { setText(e.target.value); if (err) setErr('') }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.currentTarget.blur() }
          if (e.key === 'Escape') { setText(shown); setErr(''); e.currentTarget.blur() }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            const step = (unit === 'ft' || unit === 'in' ? 0.0254 : 0.01) * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1)
            const cur = parseLen(text, unit)
            if (Number.isFinite(cur)) setText(fmtInput(Math.round((cur + step) * 10000) / 10000, unit))
          }
        }} />
      {err && <em className="field-error" role="alert">{err}</em>}
    </>
  )
}

export const FIELDS = {
  room: ['name', 'x', 'y', 'w', 'h', 'floor', 'color', 'wall_color', 'wall_material', 'height', 'roof', 'level', 'notes'],
  site: ['label', 'x', 'y', 'w', 'h'],
  wall: ['x1', 'y1', 'x2', 'y2', 'thickness', 'height', 'color', 'level'],
  door: ['x', 'y', 'width', 'rotation', 'swing', 'height', 'color', 'level'],
  window: ['x', 'y', 'width', 'rotation', 'sill', 'height', 'level'],
  stair: ['x', 'y', 'w', 'h', 'steps', 'rotation', 'level'],
  furniture: ['kind', 'x', 'y', 'w', 'h', 'rotation', 'color', 'level'],
  tree: ['kind', 'x', 'y', 'radius', 'height'],
  shrub: ['x', 'y', 'radius', 'color'],
  lawn: ['x', 'y', 'w', 'h'],
  garden_bed: ['x', 'y', 'w', 'h', 'plants'],
  hedge: ['x1', 'y1', 'x2', 'y2', 'height', 'thickness'],
  pool: ['x', 'y', 'w', 'h'],
  path: ['x', 'y', 'w', 'h', 'material'],
  fence: ['x1', 'y1', 'x2', 'y2', 'height', 'color'],
  text: ['text', 'x', 'y', 'size', 'color', 'level'],
  dimension: ['x1', 'y1', 'x2', 'y2'],
  column: ['tag', 'x', 'y', 'w', 'h', 'height', 'level', 'notes'],
  beam: ['tag', 'x1', 'y1', 'x2', 'y2', 'width', 'depth', 'level', 'notes'],
  footing: ['tag', 'x', 'y', 'w', 'h', 'depth', 'notes'],
}

function Field({ k, value, type, onChange, mixed, unit = 'm', el }) {
  const range = fieldRange(type, k)
  const isLength = range ? range.length : LENGTH_KEYS.has(k)
  const label = (LABELS[k] || k.replace(/_/g, ' ')) + (isLength ? ` (${UNITS[unit]?.short || 'm'})` : '')
  let options = SELECTS[k]
  if (k === 'kind') options = type === 'tree' ? TREE_KINDS : Object.keys(FURNITURE_KINDS)
  if (options) {
    return (
      <label className="field">
        <span>{label}</span>
        <select value={mixed ? '__mixed' : value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
          {mixed && <option value="__mixed" disabled>mixed</option>}
          {options.map((o) => <option key={o} value={o}>{o ? o.replace(/_/g, ' ') : 'default'}</option>)}
        </select>
      </label>
    )
  }
  if (COLOR_KEYS.includes(k)) {
    return (
      <label className="field">
        <span>{label}{mixed && <i className="mixed"> · mixed</i>}</span>
        <input type="color" value={value || '#ffffff'} onChange={(e) => onChange(e.target.value)} />
      </label>
    )
  }
  if (TEXT_KEYS.includes(k)) {
    return (
      <label className="field">
        <span>{label}</span>
        <input type="text" value={value ?? ''} placeholder={mixed ? 'mixed' : ''} onChange={(e) => onChange(e.target.value || undefined)} />
      </label>
    )
  }
  const validate = (v) => (el ? validateChange(el, k, v, unit) : null)
  if (isLength) {
    return (
      <label className="field">
        <span>{label}</span>
        <LengthInput value={mixed ? undefined : value} unit={unit} placeholder={mixed ? 'mixed' : 'auto'} validate={validate} onCommit={onChange} ariaLabel={label} />
      </label>
    )
  }
  return <NumberField label={label} value={value} mixed={mixed} k={k} validate={validate} onChange={onChange} />
}

function NumberField({ label, value, mixed, k, validate, onChange }) {
  const [err, setErr] = useState('')
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        className={err ? 'invalid' : ''}
        step={k === 'rotation' ? 15 : k === 'level' || k === 'steps' ? 1 : 0.05}
        value={value === undefined || value === null ? '' : Math.round(num(value) * 1000) / 1000}
        placeholder={mixed ? 'mixed' : 'auto'}
        onChange={(e) => {
          const v = e.target.value === '' ? undefined : +e.target.value
          const msg = v === undefined ? null : validate(v)
          setErr(msg || '')
          if (!msg) onChange(v)
        }}
      />
      {err && <em className="field-error" role="alert">{err}</em>}
    </label>
  )
}

/** Raw JSON editor: edit literally anything about an element. */
function JsonEditor({ el, onReplace }) {
  const [text, setText] = useState(() => JSON.stringify(el, null, 2))
  const [err, setErr] = useState('')
  useEffect(() => { setText(JSON.stringify(el, null, 2)); setErr('') }, [el])
  const apply = () => {
    try {
      const v = JSON.parse(text)
      if (!v || typeof v !== 'object' || !v.type) throw new Error('Needs an object with a "type"')
      const problems = validateElement(v)
      if (problems.length) throw new Error(problems.map((p) => p.message).join('; '))
      onReplace(v)
      setErr('')
    } catch (e) { setErr(e.message) }
  }
  return (
    <details className="card json-card">
      <summary><span><Braces size={14} /> Advanced: edit JSON</span></summary>
      <textarea className="json" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') apply() }} />
      {err && <div className="error-box">{err}</div>}
      <div className="row"><button className="btn primary sm" onClick={apply}>Apply</button><span className="muted tiny">⌘Enter · add any property, e.g. "notes"</span></div>
    </details>
  )
}

const ALIGN = [
  ['left', AlignStartVertical, 'Align left'], ['hcenter', AlignCenterVertical, 'Align centres horizontally'], ['right', AlignEndVertical, 'Align right'],
  ['top', AlignStartHorizontal, 'Align top'], ['vcenter', AlignCenterHorizontal, 'Align middles vertically'], ['bottom', AlignEndHorizontal, 'Align bottom'],
]

export default function Properties({ drawing, selected, onUpdate, onUpdateMany, onReplaceEl, onDelete, onDuplicate, onSettings, onAsk, onAlign, onDistribute, onRotate, onShowIds }) {
  const els = drawing.elements.filter((e) => selected.includes(e.id))
  const unit = unitsOf(drawing)
  if (!els.length) return <ProjectSettings drawing={drawing} onSettings={onSettings} onShowIds={onShowIds} />

  const toolbar = (
    <div className="prop-toolbar">
      <button className="icon-btn" title="Duplicate (⌘D)" onClick={() => els.forEach((e) => onDuplicate(e.id))}><Copy size={16} /></button>
      <button className="icon-btn" title="Rotate 90° (R)" onClick={() => onRotate(els)}><RotateCw size={16} /></button>
      <button className="icon-btn" title={els.every((e) => e.hidden) ? 'Show' : 'Hide'} onClick={() => onUpdateMany(els.map((e) => e.id), { hidden: els.every((e) => e.hidden) ? undefined : true })}>{els.every((e) => e.hidden) ? <EyeOff size={16} /> : <Eye size={16} />}</button>
      <button className="icon-btn" title={els.every((e) => e.locked) ? 'Unlock' : 'Lock (stops accidental moves)'} onClick={() => onUpdateMany(els.map((e) => e.id), { locked: els.every((e) => e.locked) ? undefined : true })}>{els.every((e) => e.locked) ? <Lock size={16} /> : <LockOpen size={16} />}</button>
      <span className="grow" />
      <button className="icon-btn danger" title="Delete (⌫)" onClick={() => onDelete(els.map((e) => e.id))}><Trash2 size={16} /></button>
    </div>
  )

  if (els.length > 1) {
    const counts = Object.entries(els.reduce((a, e) => ({ ...a, [e.type]: (a[e.type] || 0) + 1 }), {}))
    const bulk = bulkFields(els, FIELDS)
    const type = new Set(els.map((e) => e.type)).size === 1 ? els[0].type : null
    return (
      <div className="props">
        <h3>{els.length} items selected</h3>
        <div className="type-chips">{counts.map(([t, n]) => <span key={t} className="am-count">{n} {t.replace(/_/g, ' ')}</span>)}</div>
        {toolbar}
        <div className="eyebrow">Arrange</div>
        <div className="align-grid">
          {ALIGN.map(([k, Icon, title]) => <button key={k} className="icon-btn" title={title} onClick={() => onAlign(k)}><Icon size={16} /></button>)}
          <button className="icon-btn" title="Distribute horizontally" disabled={els.length < 3} onClick={() => onDistribute('h')}><AlignHorizontalDistributeCenter size={16} /></button>
          <button className="icon-btn" title="Distribute vertically" disabled={els.length < 3} onClick={() => onDistribute('v')}><AlignVerticalDistributeCenter size={16} /></button>
        </div>
        {bulk.length > 0 && (
          <>
            <div className="eyebrow" style={{ marginTop: 14 }}>Edit all at once</div>
            {bulk.map((k) => (
              <Field key={k} k={k} type={type} unit={unit} el={type ? els[0] : null} value={commonValue(els, k)} mixed={commonValue(els, k) === undefined && els.some((e) => e[k] !== undefined)}
                onChange={(v) => onUpdateMany(els.map((e) => e.id), { [k]: v })} />
            ))}
          </>
        )}
        <ul className="sel-list small">{els.slice(0, 12).map((e) => <li key={e.id}>{describe(e)}</li>)}{els.length > 12 && <li className="muted">and {els.length - 12} more</li>}</ul>
        <div className="quick-asks">
          {['Line these up neatly and space them evenly', 'Make these more spacious', 'Suggest 3 better arrangements for these'].map((q) => <button key={q} className="chip" onClick={() => onAsk(q)}>{q}</button>)}
        </div>
      </div>
    )
  }

  const el = els[0]
  const fields = FIELDS[el.type] || Object.keys(el).filter((k) => !['id', 'type', 'hidden', 'locked'].includes(k))
  const extra = Object.keys(el).filter((k) => !fields.includes(k) && !['id', 'type', 'hidden', 'locked'].includes(k) && (typeof el[k] !== 'object' || el[k] === null))
  return (
    <div className="props">
      <h3>{describe(el)}</h3>
      <div className="muted small">{el.type.replace(/_/g, ' ')} · {el.id}{el.locked ? ' · locked' : ''}{el.hidden ? ' · hidden' : ''}</div>
      {toolbar}
      {el.type === 'room' && <div className="stats one"><div><b>{fmtArea(area(el), unit)}</b><span>{fmtLen(num(el.w), unit)} × {fmtLen(num(el.h), unit)}</span></div></div>}
      {fields.map((k) => (
        <Field key={k} k={k} type={el.type} unit={unit} el={el} value={el[k]} onChange={(v) => onUpdate(el.id, { [k]: v })} />
      ))}
      {extra.map((k) => <Field key={k} k={k} type={el.type} unit={unit} el={el} value={el[k]} onChange={(v) => onUpdate(el.id, { [k]: v })} />)}
      <JsonEditor el={el} onReplace={(v) => onReplaceEl(el.id, v)} />
      <div className="quick-asks">
        <div className="muted small">Quick AI edits</div>
        {(el.type === 'room'
          ? ['Make it 1 m bigger', 'Furnish it', 'Add a window', 'Give me 3 layout options for this room', 'Give it a cosy colour']
          : el.type === 'tree' || el.type === 'shrub'
            ? ['Add 4 more like this in a row', 'Make it a fruit tree']
            : ['column', 'beam', 'footing'].includes(el.type)
              ? ['Is this strong enough?', 'Size this for a 2-storey house']
              : ['Make it a bit bigger', 'Move it 1 m right', 'Show me 3 alternatives']
        ).map((q) => <button key={q} className="chip" onClick={() => onAsk(q)}>{q}</button>)}
      </div>
    </div>
  )
}

function ProjectSettings({ drawing, onSettings, onShowIds }) {
  const s = { ...DEFAULT_SETTINGS, ...drawing.settings }
  const unit = unitsOf(drawing)
  const rooms = drawing.elements.filter((e) => e.type === 'room')
  const total = rooms.reduce((a, r) => a + area(r), 0)
  const problems = validateDrawing(drawing, unit)
  const n = (k, label, _step, fallback = 0) => (
    <label className="field"><span>{label} ({UNITS[unit].short})</span>
      <LengthInput value={s[k]} unit={unit} ariaLabel={label} validate={(v) => checkValue(settingSchema(k), v, k, unit)} onCommit={(v) => onSettings({ [k]: v ?? fallback })} /></label>
  )
  const sel = (k, label, opts) => (
    <label className="field"><span>{label}</span><select value={s[k] ?? ''} onChange={(e) => onSettings({ [k]: e.target.value })}>{opts.map((o) => <option key={o} value={o}>{o.replace(/_/g, ' ')}</option>)}</select></label>
  )
  const chk = (k, label, invert = false) => (
    <label className="field check"><span>{label}</span><input type="checkbox" checked={invert ? s[k] !== false : !!s[k]} onChange={(e) => onSettings({ [k]: e.target.checked })} /></label>
  )
  const col = (k, label) => <label className="field"><span>{label}</span><input type="color" value={s[k]} onChange={(e) => onSettings({ [k]: e.target.value })} /></label>
  return (
    <div className="props">
      <h3>Project</h3>
      <label className="field"><span>Name</span><input value={drawing.name} onChange={(e) => onSettings({ name: e.target.value })} /></label>
      <div className="field units-field">
        <span>Units</span>
        <div className="seg units-seg" role="radiogroup" aria-label="Units">
          {UNIT_KEYS.map((u) => (
            <button key={u} role="radio" aria-checked={unit === u} className={unit === u ? 'on' : ''} title={UNITS[u].label} onClick={() => onSettings({ units: u })}>{u === 'ft' ? "ft-in" : u}</button>
          ))}
        </div>
      </div>
      <div className="stats">
        <div><b>{rooms.length}</b><span>rooms</span></div>
        <div><b>{fmtArea(total, unit).replace(/ (m²|sq ft)$/, '')}</b><span>{unit === 'ft' || unit === 'in' ? 'sq ft' : 'm²'} built</span></div>
        <div><b>{drawing.elements.filter((e) => ['tree', 'shrub', 'lawn', 'garden_bed', 'hedge'].includes(e.type)).length}</b><span>green items</span></div>
      </div>
      <p className="muted small">Select anything on the plan to edit it. Drag on empty space to select many, or use Layers.</p>
      <div className={`check-card ${problems.length ? 'bad' : 'good'}`} data-testid="validation-card">
        <b>{problems.length ? `${problems.length} validation problem${problems.length > 1 ? 's' : ''}` : 'Everything checks out'}</b>
        <span className="muted tiny"> · same rules as the AI (schema)</span>
        {problems.length > 0 && (
          <ul className="issues">
            {problems.slice(0, 8).map((p, i) => (
              <li key={i} className="issue error">
                <span>{p.id ? <b>{p.name || p.id}</b> : <b>Settings</b>}: {p.message}</span>
                {p.id && onShowIds && <button className="link" onClick={() => onShowIds([p.id])}>Show</button>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <details className="card" open>
        <summary>Walls &amp; exterior</summary>
        {n('wall_height', 'Wall height (m)', 0.1, 3)}
        {n('wall_thickness', 'Wall thickness (m)', 0.05, 0.2)}
        {col('wall_color', 'Wall colour')}
        {sel('exterior_material', 'Exterior finish', Object.keys(WALL_TEXTURE))}
      </details>
      <details className="card">
        <summary>Roof</summary>
        {chk('show_roof', 'Show roof')}
        {sel('roof_style', 'Roof style', ['flat', 'gable'])}
        {sel('roof_material', 'Roof material', Object.keys(ROOF_TEXTURE))}
        {col('roof_color', 'Roof colour')}
      </details>
      <details className="card">
        <summary>Site, sun &amp; weather</summary>
        {col('ground_color', 'Ground colour')}
        <label className="field"><span>North direction ({fmt(num(s.north_angle))}°)</span><input type="range" min="0" max="359" step="1" value={num(s.north_angle)} onChange={(e) => onSettings({ north_angle: +e.target.value })} /></label>
        <label className="field"><span>Time of day ({fmt(s.time_of_day)}h)</span><input type="range" min="5" max="22" step="0.5" value={s.time_of_day} onChange={(e) => onSettings({ time_of_day: +e.target.value, sky: +e.target.value > 19.5 ? 'night' : 'day' })} /></label>
        <label className="field"><span>Month</span><select value={num(s.month, 6)} onChange={(e) => onSettings({ month: +e.target.value })}>{['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></label>
        {sel('weather', 'Weather', ['clear', 'cloudy', 'rain', 'snow'])}
        {sel('season', 'Season', ['auto', 'spring', 'summer', 'autumn', 'winter'])}
      </details>
      <details className="card">
        <summary>Structure</summary>
        {chk('show_structure', 'Show structure')}
        {chk('keep_structure_aligned', 'Keep structure aligned when I edit', true)}
      </details>
      <p className="muted small">Tip: everything here can also be changed by chat: “make it sunset”, “terracotta roof”, “3.5 m ceilings”.</p>
    </div>
  )
}
