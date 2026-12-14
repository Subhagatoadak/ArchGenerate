// Photorealistic renders: view catalogue, and an IndexedDB store (images are too big for localStorage).

export const RENDER_VIEWS = [
  { key: 'corner', label: 'Street corner', camera: 'iso', hint: 'Three-quarter view from the front corner' },
  { key: 'front', label: 'Front', camera: 'front', elevation: 'front', hint: 'Straight-on front facade' },
  { key: 'back', label: 'Back', camera: 'back', elevation: 'back', hint: 'From the back garden' },
  { key: 'left', label: 'Left side', camera: 'left', elevation: 'left' },
  { key: 'right', label: 'Right side', camera: 'right', elevation: 'right' },
  { key: 'aerial', label: 'Aerial', camera: 'iso', aerial: true, hint: 'Drone view of house and plot' },
  { key: 'garden', label: 'Garden', camera: 'back', hint: 'Landscaping in the foreground' },
]
export const TIMES = ['morning', 'midday', 'golden hour', 'dusk', 'night']
export const SEASONS = ['spring', 'summer', 'autumn', 'winter', 'monsoon']
export const ASPECTS = ['16:9', '4:3', '1:1', '3:4']

export const viewLabel = (r) => (r.view === 'interior' ? `${r.roomName || 'Room'} interior` : RENDER_VIEWS.find((v) => v.key === r.view)?.label || r.view)

const DB = 'archgenerate', STORE = 'renders', VERSION = 1

function open() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('This browser cannot store images')); return }
    const req = indexedDB.open(DB, VERSION)
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' }) }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
async function tx(mode, fn) {
  const db = await open()
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode)
    const out = fn(t.objectStore(STORE))
    t.oncomplete = () => { db.close(); resolve(out?.result ?? out) }
    t.onerror = () => { db.close(); reject(t.error) }
  })
}
export const loadRenders = async () => {
  try { return ((await tx('readonly', (s) => s.getAll())) || []).sort((a, b) => b.created - a.created) } catch { return [] }
}
export const saveRender = (r) => tx('readwrite', (s) => s.put(r)).catch(() => null)
export const deleteRender = (id) => tx('readwrite', (s) => s.delete(id)).catch(() => null)

/** data URL → { mime_type, data } for the API */
export const toRef = (dataUrl, kind) => {
  const [head, data] = dataUrl.split(',')
  return { kind, mime_type: head.match(/data:([^;]+)/)?.[1] || 'image/png', data }
}
