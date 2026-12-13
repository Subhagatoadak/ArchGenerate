import { DEFAULT_SETTINGS, FLOOR_COLORS, FURNITURE_KINDS, PATH_COLORS, area, describe, fmt, num } from '../lib/drawing'

const SELECTS = {
  floor: Object.keys(FLOOR_COLORS),
  material: Object.keys(PATH_COLORS),
  kind: null, // depends on type
  swing: ['left', 'right'],
  roof: ['', 'flat', 'gable', 'none'],
}
const TREE_KINDS = ['deciduous', 'conifer', 'palm', 'fruit', 'flowering']
const COLOR_KEYS = ['color', 'wall_color']
const TEXT_KEYS = ['name', 'text', 'label', 'plants', 'id']
const LABELS = { w: 'Width (m)', h: 'Depth (m)', x: 'X (m)', y: 'Y (m)', x1: 'Start X', y1: 'Start Y', x2: 'End X', y2: 'End Y', rotation: 'Rotation (°)', radius: 'Radius (m)', height: 'Height (m)', width: 'Width (m)', thickness: 'Thickness (m)', level: 'Floor (0 = ground)', sill: 'Sill height (m)', steps: 'Steps', size: 'Text size (m)', wall_color: 'Wall colour', color: 'Colour' }

const FIELDS = {
  room: ['name', 'x', 'y', 'w', 'h', 'floor', 'color', 'wall_color', 'height', 'roof', 'level'],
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
}

function Field({ k, value, type, onChange }) {
  const label = LABELS[k] || k.replace('_', ' ')
  let options = SELECTS[k]
  if (k === 'kind') options = type === 'tree' ? TREE_KINDS : Object.keys(FURNITURE_KINDS)
  if (options) {
    return (
      <label className="field">
        <span>{label}</span>
        <select value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
          {options.map((o) => <option key={o} value={o}>{o ? o.replace('_', ' ') : 'default'}</option>)}
        </select>
      </label>
    )
  }
  if (COLOR_KEYS.includes(k)) {
    return (
      <label className="field">
        <span>{label}</span>
        <input type="color" value={value || '#ffffff'} onChange={(e) => onChange(e.target.value)} />
      </label>
    )
  }
  if (TEXT_KEYS.includes(k)) {
    return (
      <label className="field">
        <span>{label}</span>
        <input type="text" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
      </label>
    )
  }
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        step={k === 'rotation' ? 15 : k === 'level' || k === 'steps' ? 1 : 0.1}
        value={value === undefined || value === null ? '' : Math.round(num(value) * 100) / 100}
        placeholder="auto"
        onChange={(e) => onChange(e.target.value === '' ? undefined : +e.target.value)}
      />
    </label>
  )
}

export default function Properties({ drawing, selected, onUpdate, onDelete, onDuplicate, onSettings, onAsk }) {
  const els = drawing.elements.filter((e) => selected.includes(e.id))
  if (!els.length) {
    const s = { ...DEFAULT_SETTINGS, ...drawing.settings }
    const rooms = drawing.elements.filter((e) => e.type === 'room')
    const total = rooms.reduce((a, r) => a + area(r), 0)
    return (
      <div className="props">
        <h3>Project</h3>
        <label className="field"><span>Name</span><input value={drawing.name} onChange={(e) => onSettings({ name: e.target.value })} /></label>
        <div className="stats">
          <div><b>{rooms.length}</b><span>rooms</span></div>
          <div><b>{fmt(total)}</b><span>m² built</span></div>
          <div><b>{drawing.elements.filter((e) => ['tree', 'shrub', 'lawn', 'garden_bed', 'hedge'].includes(e.type)).length}</b><span>green items</span></div>
        </div>
        <h4>3D look</h4>
        <label className="field"><span>Wall height (m)</span><input type="number" step="0.1" value={s.wall_height} onChange={(e) => onSettings({ wall_height: +e.target.value || 3 })} /></label>
        <label className="field"><span>Wall thickness (m)</span><input type="number" step="0.05" value={s.wall_thickness} onChange={(e) => onSettings({ wall_thickness: +e.target.value || 0.2 })} /></label>
        <label className="field"><span>Wall colour</span><input type="color" value={s.wall_color} onChange={(e) => onSettings({ wall_color: e.target.value })} /></label>
        <label className="field"><span>Ground colour</span><input type="color" value={s.ground_color} onChange={(e) => onSettings({ ground_color: e.target.value })} /></label>
        <label className="field check"><span>Show roof</span><input type="checkbox" checked={!!s.show_roof} onChange={(e) => onSettings({ show_roof: e.target.checked })} /></label>
        <label className="field"><span>Roof style</span><select value={s.roof_style} onChange={(e) => onSettings({ roof_style: e.target.value })}><option>flat</option><option>gable</option></select></label>
        <label className="field"><span>Roof colour</span><input type="color" value={s.roof_color} onChange={(e) => onSettings({ roof_color: e.target.value })} /></label>
        <label className="field"><span>Time of day ({fmt(s.time_of_day)}h)</span><input type="range" min="5" max="22" step="0.5" value={s.time_of_day} onChange={(e) => onSettings({ time_of_day: +e.target.value, sky: +e.target.value > 19.5 ? 'night' : 'day' })} /></label>
        <p className="muted">Tip: everything here can also be changed by chat — “make it sunset”, “terracotta roof”, “3.5 m ceilings”.</p>
      </div>
    )
  }
  if (els.length > 1) {
    return (
      <div className="props">
        <h3>{els.length} items selected</h3>
        <ul className="sel-list">{els.map((e) => <li key={e.id}>{describe(e)}</li>)}</ul>
        <div className="row">
          <button onClick={() => els.forEach((e) => onDuplicate(e.id))}>Duplicate</button>
          <button className="btn danger" onClick={() => onDelete(els.map((e) => e.id))}>Delete</button>
        </div>
        <button className="btn ai wide" onClick={() => onAsk('Line up the selected items neatly and space them evenly')}>Ask AI to tidy these up</button>
      </div>
    )
  }
  const el = els[0]
  const fields = FIELDS[el.type] || Object.keys(el).filter((k) => !['id', 'type'].includes(k))
  return (
    <div className="props">
      <h3>{describe(el)}</h3>
      <div className="muted small">{el.type.replace('_', ' ')} · id {el.id}</div>
      {fields.map((k) => (
        <Field key={k} k={k} type={el.type} value={el[k]} onChange={(v) => onUpdate(el.id, { [k]: v })} />
      ))}
      <div className="row">
        <button className="btn" onClick={() => onDuplicate(el.id)}>Duplicate</button>
        <button className="btn danger" onClick={() => onDelete([el.id])}>Delete</button>
      </div>
      <div className="quick-asks">
        <div className="muted small">Quick AI edits</div>
        {(el.type === 'room'
          ? ['Make it 1 m bigger', 'Add furniture to it', 'Add a window', 'Give it a cosy colour']
          : el.type === 'tree' || el.type === 'shrub'
            ? ['Add 4 more like this in a row', 'Make it a fruit tree']
            : ['Make it a bit bigger', 'Move it 1 m right', 'Remove it']
        ).map((q) => <button key={q} className="chip" onClick={() => onAsk(q)}>{q}</button>)}
      </div>
    </div>
  )
}
