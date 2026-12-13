import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import { ArrowUp, Check, Crosshair, Eye, FileText, Globe, Layers, Mic, Minus, PanelRightClose, Paperclip, Pencil, RotateCcw, ShieldCheck, Sparkles, SquarePen, Undo2, Wand2, X } from 'lucide-react'
import MiniPlan from './MiniPlan'

const DEFAULT_SUGGESTIONS = [
  'Give me 3 design options for a 3-bedroom home on a 12 × 20 m plot',
  'My plot is in Whitefield, Bengaluru — what is nearby?',
  'Design the structure and tell me how to build it',
  'Furnish it in Japandi style',
  'Show me a sunset walkthrough in 3D',
]

const SpeechRecognition = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)

function fileToAttachment(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const url = reader.result
      resolve({ mime_type: file.type || 'image/png', data: url.split(',')[1], preview: url, name: file.name })
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

function OptionCard({ opt, j, chosen, result, onPreview, onChoose }) {
  return (
    <div className={`option ${chosen ? 'chosen' : ''}`} onMouseEnter={() => onPreview(result)} onMouseLeave={() => onPreview(null)}>
      <div className="option-thumb">
        <MiniPlan drawing={result} height={104} />
        <span className="option-letter">{'ABCD'[j]}</span>
      </div>
      <div className="option-body">
        <div className="option-title"><b>{opt.title}</b>{opt.est_cost && <span className="cost">{opt.est_cost}</span>}</div>
        {opt.summary && <p>{opt.summary}</p>}
        {(opt.highlights?.length > 0 || opt.tradeoffs?.length > 0) && (
          <ul className="option-points">
            {opt.highlights?.map((h, k) => <li key={`h${k}`} className="pro"><Check size={12} /> {h}</li>)}
            {opt.tradeoffs?.map((h, k) => <li key={`t${k}`} className="con"><Minus size={12} /> {h}</li>)}
          </ul>
        )}
        <div className="option-actions">
          <button className={`btn sm ${chosen ? 'applied' : 'primary'}`} onClick={onChoose}>{chosen ? <><Check size={13} /> Applied</> : 'Use this'}</button>
          <button className="btn ghost sm" onMouseDown={() => onPreview(result)} onMouseUp={() => onPreview(null)} title="Hold to preview on the canvas"><Eye size={13} /> Preview</button>
          <span className="muted tiny">{opt.operations?.length || 0} changes</span>
        </div>
      </div>
    </div>
  )
}

export default function ChatPanel({ messages, busy, onSend, onUndo, canUndo, selectedLabel, onClearSelection, onClearChat, geminiOk, resolveOption, onChooseOption, onPreviewOption, onRetry, onCollapse }) {
  const [text, setText] = useState('')
  const [wantOptions, setWantOptions] = useState(false)
  const [attachments, setAttachments] = useState([])
  const [listening, setListening] = useState(false)
  const listRef = useRef(null)
  const inputRef = useRef(null)
  const recRef = useRef(null)
  const fileRef = useRef(null)

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, busy])

  const last = [...messages].reverse().find((m) => m.role === 'assistant')
  const suggestions = last?.suggestions?.length ? last.suggestions : DEFAULT_SUGGESTIONS

  const send = (value = text) => {
    const v = value.trim()
    if ((!v && !attachments.length) || busy) return
    onSend(v || 'Turn this image into a floor plan.', attachments, { wantOptions })
    setText('')
    setAttachments([])
    setWantOptions(false)
    inputRef.current?.focus()
  }

  const addFiles = async (files) => {
    const imgs = [...files].filter((f) => f.type.startsWith('image/') || f.type === 'application/pdf').slice(0, 4)
    const atts = await Promise.all(imgs.map(fileToAttachment))
    setAttachments((a) => [...a, ...atts].slice(0, 4))
  }

  const toggleMic = () => {
    if (!SpeechRecognition) return
    if (listening) { recRef.current?.stop(); return }
    const rec = new SpeechRecognition()
    rec.lang = navigator.language || 'en-US'
    rec.interimResults = true
    rec.continuous = false
    const startText = text ? text + ' ' : ''
    rec.onresult = (e) => setText(startText + [...e.results].map((r) => r[0].transcript).join(''))
    rec.onend = () => setListening(false)
    rec.onerror = () => setListening(false)
    recRef.current = rec
    rec.start()
    setListening(true)
  }

  return (
    <div
      className="chat"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files) }}
    >
      <div className="chat-head">
        <div className="avatar"><Sparkles size={16} /></div>
        <div className="chat-head-text">
          <div className="chat-title">AI Architect</div>
          <div className="chat-sub">
            <span className={`status ${geminiOk === false ? 'warn' : 'ok'}`} />
            {geminiOk === false ? 'Gemini key missing (see README)' : 'Gemini · web search · maps'}
          </div>
        </div>
        <button className="btn ghost sm" onClick={onClearChat} title="Start a new conversation"><SquarePen size={15} /> New</button>
        {onCollapse && <button className="icon-btn" onClick={onCollapse} title="Hide chat ( ] )"><PanelRightClose size={17} /></button>}
      </div>

      <div className="chat-list" ref={listRef}>
        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.role} ${m.error ? 'error' : ''}`}>
            {m.role === 'assistant' && <div className="avatar sm"><Sparkles size={12} /></div>}
            <div className="msg-content">
              {m.images?.length > 0 && (
                <div className="msg-images">{m.images.map((src, j) => (src.startsWith('data:application/pdf') ? <div key={j} className="pdf-thumb"><FileText size={20} /><small>PDF</small></div> : <img key={j} src={src} alt="attachment" />))}</div>
              )}
              <div className="msg-body"><Markdown>{m.content}</Markdown></div>
              {m.role === 'user' && !busy && (
                <button className="msg-edit" title="Edit and send again" onClick={() => { setText(m.content); inputRef.current?.focus() }}><Pencil size={12} /></button>
              )}
              {m.options?.length > 0 && (
                <div className="options">
                  {m.options.map((opt, j) => (
                    <OptionCard key={j} opt={opt} j={j} chosen={m.chosen === j} result={resolveOption(i, j)}
                      onPreview={onPreviewOption} onChoose={() => onChooseOption(i, j)} />
                  ))}
                </div>
              )}
              {m.error && i === messages.length - 1 && onRetry && (
                <button className="btn sm retry" onClick={onRetry}><RotateCcw size={13} /> Try again</button>
              )}
              {m.sources?.length > 0 && (
                <div className="msg-sources">{m.sources.slice(0, 4).map((s, j) => <a key={j} href={s.uri} target="_blank" rel="noreferrer"><Globe size={11} /> {s.title}</a>)}</div>
              )}
              {(m.changes > 0 || m.notes?.length > 0) && (
                <div className="msg-meta">
                  {m.changes > 0 && <span className="pill"><Check size={12} /> {m.changes} change{m.changes === 1 ? '' : 's'}</span>}
                  {m.changes > 0 && i === messages.length - 1 && canUndo && (
                    <button className="link" onClick={onUndo}><Undo2 size={12} /> Undo</button>
                  )}
                  {m.notes?.map((n, j) => <span key={j} className="note">{n}</span>)}
                </div>
              )}
              {m.warnings?.length > 0 && (
                <details className="msg-validation">
                  <summary><ShieldCheck size={12} /> Validator fixed {m.warnings.length} thing{m.warnings.length === 1 ? '' : 's'} in the AI's edits</summary>
                  <ul>{m.warnings.slice(0, 8).map((w, j) => <li key={j}>{w}</li>)}</ul>
                </details>
              )}
            </div>
          </div>
        ))}
        {busy && (
          <div className="msg assistant thinking">
            <div className="avatar sm spin-glow"><Sparkles size={12} /></div>
            <div className="msg-content"><span className="dots"><i /><i /><i /></span> <span className="shine">Designing…</span></div>
          </div>
        )}
      </div>

      <div className="chips">
        {suggestions.map((s) => (
          <button key={s} className="chip" disabled={busy} onClick={() => send(s)}><Wand2 size={12} /> {s}</button>
        ))}
      </div>

      <div className="composer">
        {selectedLabel && (
          <div className="context-chip">
            <Crosshair size={13} /> <span>Editing <b>{selectedLabel}</b>. Try “make it bigger” or “paint it blue”.</span>
            <button className="x" onClick={onClearSelection} title="Clear selection"><X size={14} /></button>
          </div>
        )}
        {attachments.length > 0 && (
          <div className="attachments">
            {attachments.map((a, i) => (
              <div key={i} className="att">
                {a.mime_type === 'application/pdf' ? <div className="pdf-thumb"><FileText size={20} /><small>{a.name.slice(0, 10)}</small></div> : <img src={a.preview} alt={a.name} />}
                <button className="x" onClick={() => setAttachments((x) => x.filter((_, j) => j !== i))}><X size={12} /></button>
              </div>
            ))}
          </div>
        )}
        <div className="composer-box">
          <textarea
            ref={inputRef}
            rows={2}
            value={text}
            placeholder={wantOptions ? 'Describe it and I will draw 2-3 options to choose from…' : selectedLabel ? `What should change about the ${selectedLabel}?` : 'Describe what to build or change…'}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => e.clipboardData.files.length && addFiles(e.clipboardData.files)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
            }}
          />
          <div className="composer-actions">
            <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
            <button className="icon-btn" title="Attach a sketch, photo or PDF plan" onClick={() => fileRef.current.click()}><Paperclip size={17} /></button>
            <button className={`opt-toggle ${wantOptions ? 'on' : ''}`} title="Ask for 2-3 alternatives to choose from" onClick={() => setWantOptions((w) => !w)}>
              <Layers size={14} /> Options
            </button>
            {SpeechRecognition && (
              <button className={`icon-btn ${listening ? 'rec' : ''}`} title="Speak" onClick={toggleMic}><Mic size={17} /></button>
            )}
            <span className="grow" />
            <button className="send" disabled={busy || (!text.trim() && !attachments.length)} onClick={() => send()} title="Send"><ArrowUp size={17} strokeWidth={2.5} /></button>
          </div>
        </div>
        <div className="composer-foot">Enter to send · Shift+Enter for a new line · ⌘K for commands</div>
      </div>
    </div>
  )
}
