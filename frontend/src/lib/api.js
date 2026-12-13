async function post(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const detail = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail || data)
    throw new Error(detail || `Request failed (${res.status})`)
  }
  return data
}

export const api = {
  health: () => fetch('/api/health').then((r) => r.json()),
  chat: (body) => post('/api/chat', body),
  regulations: (location) => post('/api/regulations', location),
  compliance: (drawing, regulations) => post('/api/compliance', { drawing, regulations }),
}
