import { useMemo, useState } from 'react'
import { ChevronRight, Eye, EyeOff, Layers as LayersIcon, Lock, LockOpen, Search, Trash2 } from 'lucide-react'
import { describe, levelOf } from '../lib/drawing'
import { TOOL_ICONS } from './icons'

export const LAYER_GROUPS = [
  ['Building', ['site', 'room', 'wall', 'door', 'window', 'stair']],
  ['Structure', ['column', 'beam', 'footing']],
  ['Furniture', ['furniture']],
  ['Garden', ['tree', 'shrub', 'lawn', 'garden_bed', 'hedge', 'pool', 'path', 'fence']],
  ['Notes', ['text', 'dimension']],
]
const iconFor = (el) => TOOL_ICONS[el.type === 'furniture' ? `furniture:${el.kind}` : el.type] || TOOL_ICONS.room

/** Every element in the project, grouped, with select / hide / lock / delete. */
export default function Layers({ drawing, selected, setSelected, level, onUpdateMany, onDelete, onZoom }) {
  const [q, setQ] = useState('')
  const [thisFloor, setThisFloor] = useState(false)
  const [closed, setClosed] = useState({})
  const sel = new Set(selected)

  const groups = useMemo(() => {
    const ql = q.trim().toLowerCase()
    const els = drawing.elements.filter((e) => (!thisFloor || levelOf(e) === level) && (!ql || `${describe(e)} ${e.id} ${e.type} ${e.name || ''} ${e.tag || ''}`.toLowerCase().includes(ql)))
    const known = new Set(LAYER_GROUPS.flatMap(([, t]) => t))
    const out = LAYER_GROUPS.map(([name, types]) => [name, els.filter((e) => types.includes(e.type))])
    out.push(['Other', els.filter((e) => !known.has(e.type))])
    return out.filter(([, list]) => list.length)
  }, [drawing.elements, q, thisFloor, level])

  const click = (e, id) => {
    if (e.shiftKey || e.metaKey || e.ctrlKey) setSelected(sel.has(id) ? selected.filter((s) => s !== id) : [...selected, id])
    else setSelected([id])
  }
  const toggle = (els, key) => {
    const on = !els.every((e) => e[key])
    onUpdateMany(els.map((e) => e.id), { [key]: on || undefined })
  }

  return (
    <div className="layers">
      <div className="studio-head">
        <span className="studio-icon" style={{ background: '#6366f118', color: '#6366f1' }}><LayersIcon size={19} /></span>
        <div><h3>Layers</h3><p>Everything in your design. Click to select (Shift for many), hide, lock or delete.</p></div>
      </div>
      <div className="layer-search">
        <Search size={14} />
        <input placeholder="Find a room, tree, column…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <label className="field check small-check"><span>Only this floor</span><input type="checkbox" checked={thisFloor} onChange={(e) => setThisFloor(e.target.checked)} /></label>
      {!groups.length && <div className="empty-state"><p>Nothing here yet.</p></div>}
      {groups.map(([name, els]) => {
        const allSel = els.every((e) => sel.has(e.id))
        return (
          <section key={name} className="layer-group">
            <div className="layer-group-head">
              <button className="layer-caret" onClick={() => setClosed((c) => ({ ...c, [name]: !c[name] }))}>
                <ChevronRight size={14} style={{ transform: closed[name] ? '' : 'rotate(90deg)' }} />
                <b>{name}</b><span className="am-count">{els.length}</span>
              </button>
              <span className="grow" />
              <button className="icon-btn xs" title={allSel ? 'Deselect group' : 'Select all in group'} onClick={() => setSelected(allSel ? selected.filter((id) => !els.some((e) => e.id === id)) : [...new Set([...selected, ...els.map((e) => e.id)])])}>
                <span className={`tick ${allSel ? 'on' : ''}`} />
              </button>
              <button className="icon-btn xs" title="Show / hide group" onClick={() => toggle(els, 'hidden')}>{els.every((e) => e.hidden) ? <EyeOff size={14} /> : <Eye size={14} />}</button>
              <button className="icon-btn xs" title="Lock / unlock group" onClick={() => toggle(els, 'locked')}>{els.every((e) => e.locked) ? <Lock size={14} /> : <LockOpen size={14} />}</button>
            </div>
            {!closed[name] && (
              <ul className="layer-list">
                {els.map((el) => {
                  const Icon = iconFor(el)
                  return (
                    <li key={el.id} className={`layer ${sel.has(el.id) ? 'on' : ''} ${el.hidden ? 'dim' : ''}`} onClick={(e) => click(e, el.id)} onDoubleClick={() => onZoom(el.id)}>
                      <Icon size={14} strokeWidth={1.8} />
                      <span className="layer-name">{el.name || el.tag || describe(el)}</span>
                      {levelOf(el) > 0 && <span className="lvl">L{levelOf(el)}</span>}
                      <span className="layer-actions" onClick={(e) => e.stopPropagation()}>
                        <button className={`icon-btn xs ${el.hidden ? 'keep' : ''}`} title={el.hidden ? 'Show' : 'Hide'} onClick={() => onUpdateMany([el.id], { hidden: el.hidden ? undefined : true })}>{el.hidden ? <EyeOff size={13} /> : <Eye size={13} />}</button>
                        <button className={`icon-btn xs ${el.locked ? 'keep' : ''}`} title={el.locked ? 'Unlock' : 'Lock'} onClick={() => onUpdateMany([el.id], { locked: el.locked ? undefined : true })}>{el.locked ? <Lock size={13} /> : <LockOpen size={13} />}</button>
                        <button className="icon-btn xs danger" title="Delete" onClick={() => onDelete([el.id])}><Trash2 size={13} /></button>
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )
      })}
    </div>
  )
}
