import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'

const DEFAULT_SUGGESTIONS = [
  'Design a 3-bedroom family home with a garden on a 12 × 20 m plot',
  'Add trees along the boundary and a lawn in front',
  'Show it to me in 3D',
  'Make the walls taller and add a gable roof',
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
    const imgs = [...files].filter((f) => f.type.startsWith('image/')).slice(0, 4)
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
        <div>
          <div className="chat-title">✨ AI Architect</div>
          <div className="chat-sub">{geminiOk === false ? '⚠️ Gemini key missing – see README' : 'Describe it, I’ll draw it. Ask for any change.'}</div>
        </div>
        <button className="ghost small" onClick={onClearChat} title="Start a new conversation">New chat</button>
      </div>

      <div className="chat-list" ref={listRef}>
        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.role} ${m.error ? 'error' : ''}`}>
            {m.images?.length > 0 && (
              <div className="msg-images">{m.images.map((src, j) => <img key={j} src={src} alt="attachment" />)}</div>
            )}
            <div className="msg-body"><Markdown>{m.content}</Markdown></div>
            {(m.changes > 0 || m.notes?.length > 0) && (
              <div className="msg-meta">
                {m.changes > 0 && <span>✏️ {m.changes} change{m.changes === 1 ? '' : 's'} applied</span>}
                {m.changes > 0 && i === messages.length - 1 && canUndo && (
                  <button className="link" onClick={onUndo}>Undo</button>
                )}
                {m.notes?.map((n, j) => <span key={j} className="note">{n}</span>)}
              </div>
            )}
          </div>
        ))}
        {busy && (
          <div className="msg assistant thinking"><span className="dots"><i /><i /><i /></span> Designing…</div>
        )}
      </div>

      <div className="chips">
        {suggestions.map((s) => (
          <button key={s} className="chip" disabled={busy} onClick={() => send(s)}>{s}</button>
        ))}
      </div>

      <div className="composer">
        {selectedLabel && (
          <div className="context-chip">
            🎯 Editing: <b>{selectedLabel}</b> — say “make it bigger”, “paint it blue”, “move it left”…
            <button className="x" onClick={onClearSelection} title="Clear selection">×</button>
          </div>
        )}
        {attachments.length > 0 && (
          <div className="attachments">
            {attachments.map((a, i) => (
              <div key={i} className="att">
                <img src={a.preview} alt={a.name} />
                <button className="x" onClick={() => setAttachments((x) => x.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
          </div>
        )}
        <div className="composer-row">
          <textarea
            ref={inputRef}
            rows={2}
            value={text}
            placeholder={selectedLabel ? `What should change about the ${selectedLabel}?` : 'e.g. “Add a kitchen next to the living room” or “Plant mango trees in the back”'}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => e.clipboardData.files.length && addFiles(e.clipboardData.files)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
            }}
          />
          <div className="composer-actions">
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
            <button className="icon" title="Attach a sketch or photo" onClick={() => fileRef.current.click()}>📎</button>
            {SpeechRecognition && (
              <button className={`icon ${listening ? 'rec' : ''}`} title="Speak" onClick={toggleMic}>🎙️</button>
            )}
            <button className="primary send" disabled={busy || (!text.trim() && !attachments.length)} onClick={() => send()}>➤</button>
          </div>
        </div>
      </div>
    </div>
  )
}
