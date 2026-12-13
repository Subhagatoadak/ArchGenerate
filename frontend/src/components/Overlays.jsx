import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CornerDownLeft, Search } from 'lucide-react'

/** ⌘K command palette. commands: [{ id, label, group, icon?, hint?, run, keywords? }] */
export function CommandPalette({ commands, onClose }) {
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const listRef = useRef(null)
  const results = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return commands.filter((c) => words.every((w) => `${c.label} ${c.group} ${c.keywords || ''}`.toLowerCase().includes(w))).slice(0, 60)
  }, [q, commands])
  useEffect(() => setI(0), [q])
  useEffect(() => { listRef.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }) }, [i])
  const run = (c) => { onClose(); setTimeout(() => c.run(), 0) }
  let lastGroup = null
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="cmdk" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-search">
          <Search size={17} />
          <input autoFocus placeholder="Type a command or search…" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(x + 1, results.length - 1)) }
              if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(x - 1, 0)) }
              if (e.key === 'Enter' && results[i]) run(results[i])
              if (e.key === 'Escape') onClose()
            }} />
          <kbd>esc</kbd>
        </div>
        <div className="palette-list" ref={listRef}>
          {!results.length && <div className="palette-empty">No matching commands. Press esc and ask the AI in the chat instead.</div>}
          {results.map((c, k) => {
            const head = c.group !== lastGroup ? <div className="palette-group" key={`g-${c.group}`}>{c.group}</div> : null
            lastGroup = c.group
            const Icon = c.icon
            return [
              head,
              <button key={c.id} className={`palette-item ${k === i ? 'on' : ''}`} onMouseEnter={() => setI(k)} onClick={() => run(c)}>
                {Icon ? <Icon size={16} /> : <span style={{ width: 16 }} />}
                <span className="grow">{c.label}</span>
                {c.hint && <kbd>{c.hint}</kbd>}
                {k === i && <CornerDownLeft size={14} className="muted" />}
              </button>,
            ]
          })}
        </div>
      </div>
    </div>
  )
}

/** Right-click menu. items: [{ label, icon, run, hint, danger, disabled } | 'sep'] */
export function ContextMenu({ x, y, items, onClose }) {
  const ref = useRef(null)
  const [pos, setPos] = useState({ left: x, top: y })
  useLayoutEffect(() => {
    const r = ref.current.getBoundingClientRect()
    setPos({ left: Math.min(x, window.innerWidth - r.width - 8), top: Math.min(y, window.innerHeight - r.height - 8) })
  }, [x, y])
  useEffect(() => {
    const close = (e) => { if (!ref.current?.contains(e.target)) onClose() }
    const esc = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', esc)
    window.addEventListener('blur', onClose)
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc); window.removeEventListener('blur', onClose) }
  }, [onClose])
  return (
    <div ref={ref} className="ctx-menu" style={pos} onContextMenu={(e) => e.preventDefault()}>
      {items.map((it, k) => {
        if (it === 'sep') return <div key={k} className="ctx-sep" />
        const Icon = it.icon
        return (
          <button key={k} className={it.danger ? 'danger' : ''} disabled={it.disabled} onClick={() => { onClose(); it.run() }}>
            {Icon ? <Icon size={15} /> : <span style={{ width: 15 }} />}
            <span className="grow">{it.label}</span>
            {it.hint && <kbd>{it.hint}</kbd>}
          </button>
        )
      })}
    </div>
  )
}
