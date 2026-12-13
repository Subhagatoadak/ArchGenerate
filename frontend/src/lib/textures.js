// Procedural PBR-ish textures drawn on canvases (no downloads, exportable to GLB).
import * as THREE from 'three'

const SIZE = 512
const cache = new Map()

function rng(seed) {
  let s = seed >>> 0 || 1
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
}

function canvas() {
  const c = document.createElement('canvas')
  c.width = c.height = SIZE
  return [c, c.getContext('2d')]
}

function noise(ctx, r, amount, alpha = 0.08, size = 2) {
  for (let i = 0; i < amount; i++) {
    const v = r() > 0.5 ? 255 : 0
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * r()})`
    ctx.fillRect(r() * SIZE, r() * SIZE, size * (0.5 + r()), size * (0.5 + r()))
  }
}

function shade(hex, f) {
  const c = new THREE.Color(hex)
  c.offsetHSL(0, 0, f)
  return `#${c.getHexString()}`
}

const PAINTERS = {
  wood(ctx, r, color = '#b8865a') {
    const rows = 6
    const h = SIZE / rows
    for (let i = 0; i < rows; i++) {
      let x = -r() * SIZE
      while (x < SIZE) {
        const len = SIZE * (0.45 + r() * 0.5)
        ctx.fillStyle = shade(color, (r() - 0.5) * 0.12)
        ctx.fillRect(x, i * h, len, h)
        for (let g = 0; g < 9; g++) {
          ctx.strokeStyle = `rgba(60,35,15,${0.05 + r() * 0.08})`
          ctx.lineWidth = 1 + r() * 1.5
          ctx.beginPath()
          const y = i * h + r() * h
          ctx.moveTo(x, y)
          ctx.bezierCurveTo(x + len * 0.3, y + (r() - 0.5) * 8, x + len * 0.6, y + (r() - 0.5) * 8, x + len, y)
          ctx.stroke()
        }
        ctx.fillStyle = 'rgba(40,25,10,0.5)'
        ctx.fillRect(x, i * h, 2, h)
        x += len
      }
      ctx.fillStyle = 'rgba(40,25,10,0.45)'
      ctx.fillRect(0, i * h, SIZE, 2)
    }
    noise(ctx, r, 2500, 0.05)
  },
  herringbone(ctx, r, color = '#b98a5a') {
    ctx.fillStyle = color
    ctx.fillRect(0, 0, SIZE, SIZE)
    const w = 32, l = 128
    for (let y = -l; y < SIZE + l; y += w * 2) {
      for (let x = -l; x < SIZE + l; x += w * 2) {
        for (const flip of [0, 1]) {
          ctx.save()
          ctx.translate(x + flip * w, y + flip * w)
          ctx.rotate(flip ? -Math.PI / 4 : Math.PI / 4)
          ctx.fillStyle = shade(color, (r() - 0.5) * 0.14)
          ctx.fillRect(0, 0, l, w)
          ctx.strokeStyle = 'rgba(50,30,10,0.45)'
          ctx.strokeRect(0, 0, l, w)
          ctx.restore()
        }
      }
    }
    noise(ctx, r, 2000, 0.05)
  },
  tile(ctx, r, color = '#e6e2da', n = 4) {
    const s = SIZE / n
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      ctx.fillStyle = shade(color, (r() - 0.5) * 0.05)
      ctx.fillRect(i * s, j * s, s, s)
    }
    noise(ctx, r, 3000, 0.04)
    ctx.strokeStyle = 'rgba(120,115,105,0.7)'
    ctx.lineWidth = 3
    for (let i = 0; i <= n; i++) {
      ctx.beginPath(); ctx.moveTo(i * s, 0); ctx.lineTo(i * s, SIZE); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(0, i * s); ctx.lineTo(SIZE, i * s); ctx.stroke()
    }
  },
  marble(ctx, r, color = '#f2f0ec') {
    ctx.fillStyle = color
    ctx.fillRect(0, 0, SIZE, SIZE)
    for (let v = 0; v < 14; v++) {
      ctx.strokeStyle = `rgba(120,120,130,${0.08 + r() * 0.18})`
      ctx.lineWidth = 0.5 + r() * 2.5
      ctx.beginPath()
      let x = r() * SIZE, y = 0
      ctx.moveTo(x, y)
      while (y < SIZE) {
        x += (r() - 0.5) * 40; y += 10 + r() * 25
        ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
    ctx.strokeStyle = 'rgba(150,145,140,0.5)'
    ctx.lineWidth = 2
    ctx.strokeRect(0, 0, SIZE, SIZE)
  },
  terrazzo(ctx, r, color = '#d9d3c7') {
    ctx.fillStyle = color
    ctx.fillRect(0, 0, SIZE, SIZE)
    const chips = ['#8a8178', '#f4f1ec', '#b9a38a', '#6f7b78', '#c46a4a']
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = chips[Math.floor(r() * chips.length)]
      ctx.beginPath()
      const x = r() * SIZE, y = r() * SIZE, s = 2 + r() * 7
      ctx.moveTo(x, y); ctx.lineTo(x + s, y + r() * s); ctx.lineTo(x + r() * s, y + s); ctx.closePath(); ctx.fill()
    }
  },
  carpet(ctx, r, color = '#b9a89a') {
    ctx.fillStyle = color
    ctx.fillRect(0, 0, SIZE, SIZE)
    noise(ctx, r, 30000, 0.12, 1.5)
  },
  concrete(ctx, r, color = '#b7b5b0') {
    ctx.fillStyle = color
    ctx.fillRect(0, 0, SIZE, SIZE)
    noise(ctx, r, 9000, 0.08, 3)
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(0,0,0,${r() * 0.05})`
      ctx.beginPath(); ctx.arc(r() * SIZE, r() * SIZE, 10 + r() * 60, 0, 7); ctx.fill()
    }
  },
  plaster(ctx, r, color = '#f4f1ea') {
    ctx.fillStyle = color
    ctx.fillRect(0, 0, SIZE, SIZE)
    noise(ctx, r, 12000, 0.035, 3)
  },
  stone(ctx, r, color = '#a8a39a') {
    ctx.fillStyle = '#6f6a62'
    ctx.fillRect(0, 0, SIZE, SIZE)
    let y = 0
    while (y < SIZE) {
      const h = 40 + r() * 50
      let x = -r() * 60
      while (x < SIZE) {
        const w = 60 + r() * 90
        ctx.fillStyle = shade(color, (r() - 0.5) * 0.2)
        ctx.beginPath()
        ctx.roundRect(x + 3, y + 3, w - 6, h - 6, 10)
        ctx.fill()
        x += w
      }
      y += h
    }
    noise(ctx, r, 6000, 0.08, 2)
  },
  brick(ctx, r, color = '#b5643f') {
    ctx.fillStyle = '#d8d0c4'
    ctx.fillRect(0, 0, SIZE, SIZE)
    const bh = SIZE / 8, bw = SIZE / 4
    for (let row = 0; row < 8; row++) {
      const off = row % 2 ? bw / 2 : 0
      for (let x = -off; x < SIZE; x += bw) {
        ctx.fillStyle = shade(color, (r() - 0.5) * 0.12)
        ctx.fillRect(x + 3, row * bh + 3, bw - 6, bh - 6)
      }
    }
    noise(ctx, r, 6000, 0.08, 2)
  },
  grass(ctx, r, color = '#6fa046') {
    ctx.fillStyle = color
    ctx.fillRect(0, 0, SIZE, SIZE)
    for (let i = 0; i < 16000; i++) {
      ctx.strokeStyle = shade(color, (r() - 0.45) * 0.22)
      ctx.lineWidth = 1
      const x = r() * SIZE, y = r() * SIZE
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (r() - 0.5) * 3, y - 3 - r() * 5); ctx.stroke()
    }
  },
  roof_tiles(ctx, r, color = '#9a5b3f') {
    ctx.fillStyle = shade(color, -0.15)
    ctx.fillRect(0, 0, SIZE, SIZE)
    const rows = 8, cols = 8, h = SIZE / rows, w = SIZE / cols
    for (let row = 0; row < rows; row++) {
      for (let c = -1; c <= cols; c++) {
        const x = c * w + (row % 2 ? w / 2 : 0)
        const g = ctx.createLinearGradient(x, row * h, x + w, row * h)
        g.addColorStop(0, shade(color, -0.08)); g.addColorStop(0.5, shade(color, 0.06 + (r() - 0.5) * 0.08)); g.addColorStop(1, shade(color, -0.1))
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.moveTo(x, row * h)
        ctx.lineTo(x + w, row * h)
        ctx.lineTo(x + w, row * h + h * 0.8)
        ctx.quadraticCurveTo(x + w / 2, row * h + h * 1.15, x, row * h + h * 0.8)
        ctx.closePath()
        ctx.fill()
      }
    }
  },
  metal(ctx, r, color = '#7d8790') {
    const n = 16, w = SIZE / n
    for (let i = 0; i < n; i++) {
      const g = ctx.createLinearGradient(i * w, 0, (i + 1) * w, 0)
      g.addColorStop(0, shade(color, -0.12)); g.addColorStop(0.5, shade(color, 0.12)); g.addColorStop(1, shade(color, -0.12))
      ctx.fillStyle = g
      ctx.fillRect(i * w, 0, w, SIZE)
    }
  },
  slate(ctx, r, color = '#4e5660') {
    ctx.fillStyle = shade(color, -0.1)
    ctx.fillRect(0, 0, SIZE, SIZE)
    const rows = 10, h = SIZE / rows, w = SIZE / 6
    for (let row = 0; row < rows; row++) for (let x = -(row % 2) * w / 2; x < SIZE; x += w) {
      ctx.fillStyle = shade(color, (r() - 0.5) * 0.1)
      ctx.fillRect(x + 2, row * h + 2, w - 4, h - 3)
    }
  },
  paving(ctx, r, color = '#c9c3b8') { PAINTERS.tile(ctx, r, color, 6); noise(ctx, r, 4000, 0.06, 2) },
  gravel(ctx, r, color = '#d2c7ad') {
    ctx.fillStyle = color
    ctx.fillRect(0, 0, SIZE, SIZE)
    for (let i = 0; i < 9000; i++) {
      ctx.fillStyle = shade(color, (r() - 0.5) * 0.3)
      ctx.beginPath(); ctx.arc(r() * SIZE, r() * SIZE, 1 + r() * 3, 0, 7); ctx.fill()
    }
  },
  soil(ctx, r, color = '#6b4a2f') {
    ctx.fillStyle = color
    ctx.fillRect(0, 0, SIZE, SIZE)
    noise(ctx, r, 15000, 0.15, 2.5)
  },
  water(ctx, r) {
    const g = ctx.createLinearGradient(0, 0, SIZE, SIZE)
    g.addColorStop(0, '#2b9fd6'); g.addColorStop(1, '#46c0e8')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, SIZE, SIZE)
    for (let i = 0; i < 160; i++) {
      ctx.strokeStyle = `rgba(255,255,255,${0.08 + r() * 0.2})`
      ctx.lineWidth = 1 + r() * 2
      ctx.beginPath()
      const x = r() * SIZE, y = r() * SIZE, l = 20 + r() * 50
      ctx.moveTo(x, y); ctx.quadraticCurveTo(x + l / 2, y - 6, x + l, y); ctx.stroke()
    }
  },
}

// Texture for a material name, tiled to cover a surface of (w × h) meters.
// `scale` = meters covered by one texture tile.
export function texture(name, { color, w = 1, h = 1, scale = 2 } = {}) {
  const painter = PAINTERS[name]
  if (!painter || typeof document === 'undefined') return null
  const key = `${name}|${color || ''}`
  let base = cache.get(key)
  if (!base) {
    const [c, ctx] = canvas()
    painter(ctx, rng([...key].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7)), color)
    base = new THREE.CanvasTexture(c)
    base.colorSpace = THREE.SRGBColorSpace
    base.wrapS = base.wrapT = THREE.RepeatWrapping
    base.anisotropy = 8
    cache.set(key, base)
  }
  const rkey = `${key}|${(w / scale).toFixed(2)}|${(h / scale).toFixed(2)}`
  let t = cache.get(rkey)
  if (!t) {
    t = base.clone()
    t.repeat.set(Math.max(w / scale, 0.05), Math.max(h / scale, 0.05))
    t.needsUpdate = true
    cache.set(rkey, t)
  }
  return t
}

export const FLOOR_TEXTURE = {
  wood: ['wood', 1.6], tile: ['tile', 2.4], marble: ['marble', 1.2], carpet: ['carpet', 2],
  concrete: ['concrete', 4], stone: ['stone', 2], terrazzo: ['terrazzo', 2], herringbone: ['herringbone', 1.6],
}
export const WALL_TEXTURE = { plaster: ['plaster', 3], brick: ['brick', 1.4], stone: ['stone', 2.4], wood: ['wood', 1.6], concrete: ['concrete', 3] }
export const ROOF_TEXTURE = { tiles: ['roof_tiles', 1.6], metal: ['metal', 2], slate: ['slate', 1.4], concrete: ['concrete', 4] }
export const PATH_TEXTURE = { paving: ['paving', 2.4], gravel: ['gravel', 2], wood: ['wood', 1.6], concrete: ['concrete', 3], brick: ['brick', 1.2] }
