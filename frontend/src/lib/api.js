async function request(path, { method = 'GET', body, params } = {}) {
  const url = params ? `${path}?${new URLSearchParams(params)}` : path
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const detail = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail || data)
    throw new Error(detail || `Request failed (${res.status})`)
  }
  return data
}
const post = (path, body) => request(path, { method: 'POST', body })

export const api = {
  health: () => request('/api/health'),
  chat: (body) => post('/api/chat', body),
  regulations: (location) => post('/api/regulations', location),
  compliance: (drawing, regulations) => post('/api/compliance', { drawing, regulations }),
  geocode: (q) => request('/api/geo/search', { params: { q } }),
  reverse: (lat, lon) => request('/api/geo/reverse', { params: { lat, lon } }),
  nearby: (lat, lon) => post('/api/geo/nearby', { lat, lon }),
  siteAnalysis: (body) => post('/api/site-analysis', body),
  structural: (body) => post('/api/structural', body),
  buildGuide: (body) => post('/api/build-guide', body),
  interior: (body) => post('/api/interior', body),
  importPlan: (body) => post('/api/import-plan', body),
  validate: (body) => post('/api/validate', body),
  resolveMapLink: (url) => post('/api/geo/resolve-url', { url }),
  costRates: (body) => post('/api/cost-rates', body),
  render: (body) => post('/api/render', body),
}
