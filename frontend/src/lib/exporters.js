export function download(blobOrUrl, filename) {
  const url = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  if (typeof blobOrUrl !== 'string') setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export const slug = (name) => (name || 'design').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'design'

export function svgString(svg) {
  const clone = svg.cloneNode(true)
  const { width, height } = svg.getBoundingClientRect()
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('width', width)
  clone.setAttribute('height', height)
  clone.setAttribute('viewBox', `0 0 ${width} ${height}`)
  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  bg.setAttribute('width', '100%')
  bg.setAttribute('height', '100%')
  bg.setAttribute('fill', '#ffffff')
  clone.insertBefore(bg, clone.firstChild)
  clone.style.fontFamily = 'Inter, system-ui, sans-serif'
  return new XMLSerializer().serializeToString(clone)
}

export function svgToPng(svg, scale = 2) {
  return new Promise((resolve, reject) => {
    const { width, height } = svg.getBoundingClientRect()
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = width * scale
      canvas.height = height * scale
      const ctx = canvas.getContext('2d')
      ctx.scale(scale, scale)
      ctx.drawImage(img, 0, 0)
      canvas.toBlob(resolve, 'image/png')
    }
    img.onerror = reject
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgString(svg))
  })
}

const blobToBase64 = (blob) =>
  new Promise((resolve) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result.split(',')[1])
    r.readAsDataURL(blob)
  })

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// A single self-contained HTML file anyone can double-click to orbit the 3D model.
export async function viewerHtml(glbBlob, title) {
  const b64 = await blobToBase64(glbBlob)
  const t = escapeHtml(title)
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${t} – 3D model</title>
<script type="module" src="https://ajax.googleapis.com/ajax/libs/model-viewer/3.5.0/model-viewer.min.js"></script>
<style>
  html,body{margin:0;height:100%;font-family:system-ui,sans-serif;background:#eef2f6}
  model-viewer{width:100%;height:100%;--poster-color:transparent}
  header{position:fixed;top:12px;left:12px;background:#fff;padding:10px 14px;border-radius:10px;box-shadow:0 2px 10px #0002;z-index:2}
  header b{display:block}
  header small{color:#667}
</style>
</head>
<body>
<header><b>${t}</b><small>Drag to rotate · scroll to zoom · made with ArchGenerate</small></header>
<model-viewer src="data:model/gltf-binary;base64,${b64}" camera-controls auto-rotate shadow-intensity="1" exposure="1.05" ar alt="${t}"></model-viewer>
</body>
</html>`
}

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image()
  img.onload = () => resolve(img)
  img.onerror = () => reject(new Error('Could not render image'))
  img.src = src
})

/** SVG markup (with width/height) → PNG data URL. */
export async function markupToPng(markup, width, height, scale = 1.5) {
  const img = await loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

/** Re-encode a (large PNG) data URL as JPEG to keep PDFs small. */
export async function toJpeg(dataUrl, quality = 0.86, maxW = 1800) {
  if (!dataUrl) return null
  const img = await loadImage(dataUrl)
  const k = Math.min(1, maxW / img.width)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.width * k)
  canvas.height = Math.round(img.height * k)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', quality)
}
