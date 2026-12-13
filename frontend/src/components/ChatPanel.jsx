import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import { ArrowUp, Check, Crosshair, FileText, Globe, Mic, Paperclip, Sparkles, SquarePen, Undo2, Wand2, X } from 'lucide-react'

const DEFAULT_SUGGESTIONS = [
  'Design a 3-bedroom family home with a garden on a 12 × 20 m plot',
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

export default function ChatPanel({ messages, busy, onSend, onUndo, canUndo, selectedLabel, onClearSelection, onClearChat, geminiOk }) {
  const [text, setText] = useState('')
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
    onSend(v || 'Turn this image into a floor plan.', attachments)
    setText('')
    setAttachments([])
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
            placeholder={selectedLabel ? `What should change about the ${selectedLabel}?` : 'Describe what to build or change…'}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => e.clipboardData.files.length && addFiles(e.clipboardData.files)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
            }}
          />
          <div className="composer-actions">
            <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
            <button className="icon-btn" title="Attach a sketch, photo or PDF plan" onClick={() => fileRef.current.click()}><Paperclip size={17} /></button>
            {SpeechRecognition && (
              <button className={`icon-btn ${listening ? 'rec' : ''}`} title="Speak" onClick={toggleMic}><Mic size={17} /></button>
            )}
            <span className="grow" />
            <button className="send" disabled={busy || (!text.trim() && !attachments.length)} onClick={() => send()} title="Send"><ArrowUp size={17} strokeWidth={2.5} /></button>
          </div>
        </div>
        <div className="composer-foot">Enter to send · Shift+Enter for a new line · drop images or PDFs</div>
      </div>
    </div>
  )
}
