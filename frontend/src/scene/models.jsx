import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Line } from '@react-three/drei'
import * as THREE from 'three'
import {
  FURNITURE_KINDS, PATH_COLORS, buildStage, levelOf, num, openingEnds, openingsOnSegment, wallSegments,
} from '../lib/drawing'
import { FLOOR_TEXTURE, PATH_TEXTURE, ROOF_TEXTURE, WALL_TEXTURE, texture } from '../lib/textures'
import { Anim, useAnim } from './anim'

const DOOR_H = 2.1
const SLAB = 0.2
const SEL = '#2f6fed'

// Standard material with selection glow; `xray` makes it see-through for the structure view.
function Mat({ color = '#ffffff', map, sel, xray, rough = 0.85, metal = 0, ...rest }) {
  return (
    <meshStandardMaterial
      color={color}
      map={map || null}
      roughness={rough}
      metalness={metal}
      emissive={sel ? SEL : '#000000'}
      emissiveIntensity={sel ? 0.45 : 0}
      transparent={!!xray}
      opacity={xray ? 0.18 : 1}
      depthWrite={!xray}
      {...rest}
    />
  )
}

// Box helper: position, size, color.
function B({ p, s, c = '#ccc', sel, map, rough, metal, cast = true, ...rest }) {
  return (
    <mesh position={p} castShadow={cast} receiveShadow>
      <boxGeometry args={s} />
      <Mat color={c} sel={sel} map={map} rough={rough} metal={metal} {...rest} />
    </mesh>
  )
}

export function Model({ elements, all, s, selected, onSelect, showLabels, season, xray }) {
  const H = num(s.wall_height, 3)
  const sel = new Set(selected)
  const click = (id) => (e) => { e.stopPropagation(); onSelect(id, e.shiftKey) }
  const segs = useMemo(() => wallSegments(elements, s), [elements, s])
  const showStructure = !!s.show_structure

  return (
    <>
      {segs.map((seg, i) => (
        <Anim key={`w${i}-${seg.a}-${seg.b}`} stage={3} level={seg.level} pivot={[0, seg.level * H, 0]}>
          <WallSegment seg={seg} elements={elements} base={seg.level * H} s={s} all={all}
            sel={seg.ids.some((id) => sel.has(id))} onClick={click(seg.ids[0])} xray={showStructure || xray} />
        </Anim>
      ))}
      {elements.map((el) => {
        if (['column', 'beam', 'footing'].includes(el.type) && !showStructure) return null
        const level = levelOf(el)
        const base = level * H
        const props = { el, base, sel: sel.has(el.id), onClick: click(el.id), s, H, season }
        const stage = buildStage(el.type)
        const x = num(el.x), y = num(el.y), w = num(el.w, 1), h = num(el.h, 1)
        const center = [x + w / 2, base, y + h / 2]
        let node = null, mode = 'y', pivot = [0, base, 0]
        switch (el.type) {
          case 'room': node = <Room {...props} all={all} showLabels={showLabels} />; break
          case 'door': node = <Door {...props} />; break
          case 'window': node = <Window {...props} />; break
          case 'furniture': node = <Furniture {...props} />; mode = 'pop'; pivot = center; break
          case 'stair': node = <Stair {...props} />; break
          case 'tree': node = <Tree {...props} />; mode = 'pop'; pivot = [x, base, y]; break
          case 'shrub': node = <Shrub {...props} />; mode = 'pop'; pivot = [x, base, y]; break
          case 'lawn': node = <Flat {...props} tex="grass" color="#7cb552" scale={2} y={0.015} />; break
          case 'path': node = <Flat {...props} tex={(PATH_TEXTURE[el.material] || PATH_TEXTURE.paving)[0]} color={PATH_COLORS[el.material] || PATH_COLORS.paving} scale={(PATH_TEXTURE[el.material] || PATH_TEXTURE.paving)[1]} y={0.025} />; break
          case 'garden_bed': node = <GardenBed {...props} />; break
          case 'pool': node = <Pool {...props} />; break
          case 'hedge': node = <Hedge {...props} />; break
          case 'fence': node = <Fence {...props} />; break
          case 'site': node = <Site {...props} />; break
          case 'column': node = <Column {...props} />; break
          case 'beam': node = <Beam {...props} />; break
          case 'footing': node = <Footing {...props} />; pivot = [0, -num(el.depth, 1.5), 0]; break
          default: node = null
        }
        if (!node) return null
        return <Anim key={el.id} stage={stage} level={level} pivot={pivot} mode={mode}>{node}</Anim>
      })}
    </>
  )
}

// ----------------------------------------------------------------- building
function wallTexture(material, color, len, h) {
  const [name, scale] = WALL_TEXTURE[material] || WALL_TEXTURE.plaster
  return texture(name, { color: name === 'plaster' || name === 'concrete' ? color : undefined, w: len, h, scale })
}

function WallSegment({ seg, elements, base, sel, onClick, xray, s, all }) {
  const [ax, ay] = seg.a
  const [bx, by] = seg.b
  const len = Math.hypot(bx - ax, by - ay)
  if (len < 0.01) return null
  const ux = (bx - ax) / len, uy = (by - ay) / len
  const rotY = -Math.atan2(uy, ux)
  const Hh = seg.height
  const room = all.find((r) => r.id === seg.ids[0])
  const material = room?.wall_material || s.exterior_material || 'plaster'
  const pieces = []
  let t = 0
  for (const o of openingsOnSegment(seg, elements)) {
    if (o.t0 > t) pieces.push([t, o.t0, 0, Hh])
    if (o.el.type === 'door') pieces.push([o.t0, o.t1, num(o.el.height, DOOR_H), Hh])
    else {
      const sill = num(o.el.sill, 0.9)
      const top = Math.min(sill + num(o.el.height, 1.3), Hh - 0.1)
      pieces.push([o.t0, o.t1, 0, sill])
      pieces.push([o.t0, o.t1, top, Hh])
    }
    t = Math.max(t, o.t1)
  }
  if (t < len) pieces.push([t, len, 0, Hh])
  return (
    <group onClick={onClick}>
      {pieces.filter(([t0, t1, y0, y1]) => t1 - t0 > 0.001 && y1 - y0 > 0.001).map(([t0, t1, y0, y1], i) => {
        const ext = (t0 === 0 ? seg.thickness / 2 : 0) + (t1 === len ? seg.thickness / 2 : 0)
        const mid = (t0 + t1) / 2 + ((t1 === len ? seg.thickness / 4 : 0) - (t0 === 0 ? seg.thickness / 4 : 0))
        const L = t1 - t0 + ext
        return (
          <mesh key={i} position={[ax + ux * mid, base + (y0 + y1) / 2, ay + uy * mid]} rotation-y={rotY} castShadow={!xray} receiveShadow>
            <boxGeometry args={[L, y1 - y0, seg.thickness]} />
            <Mat color={material === 'plaster' ? '#ffffff' : seg.color} map={wallTexture(material, seg.color, L, y1 - y0)} sel={sel} xray={xray} />
          </mesh>
        )
      })}
      {/* skirting / plinth band at the bottom of the wall */}
      {!xray && base === 0 && (
        <mesh position={[ax + ux * len / 2, 0.06, ay + uy * len / 2]} rotation-y={rotY}>
          <boxGeometry args={[len + seg.thickness, 0.12, seg.thickness + 0.03]} />
          <meshStandardMaterial color="#8d8a84" roughness={0.9} />
        </mesh>
      )}
    </group>
  )
}

function Room({ el, base, sel, onClick, s, H, all, showLabels }) {
  const ctx = useAnim()
  const light = useRef()
  const x = num(el.x), y = num(el.y), w = num(el.w), h = num(el.h)
  const lvl = levelOf(el)
  const cx = x + w / 2, cz = y + h / 2
  const rh = num(el.height, H)
  const [texName, scale] = FLOOR_TEXTURE[el.floor] || (el.color ? [null] : FLOOR_TEXTURE.tile)
  const map = texName ? texture(texName, { w, h, scale }) : null
  const covered = all.some((o) => o.type === 'room' && levelOf(o) === lvl + 1 && cx > num(o.x) && cx < num(o.x) + num(o.w) && cz > num(o.y) && cz < num(o.y) + num(o.h))
  const roofStyle = el.roof || s.roof_style
  const showRoof = s.show_roof && !covered && roofStyle !== 'none'
  useFrame(() => {
    if (light.current) light.current.intensity = ctx.night.current * 7
  })
  return (
    <group>
      <mesh position={[cx, base + (lvl > 0 ? -SLAB / 2 : 0.04), cz]} receiveShadow onClick={onClick}>
        <boxGeometry args={[w, lvl > 0 ? SLAB : 0.08, h]} />
        <Mat color={map ? '#ffffff' : el.color || '#e9e4da'} map={map} sel={sel} rough={el.floor === 'marble' ? 0.25 : el.floor === 'tile' ? 0.45 : 0.75} />
      </mesh>
      {map && el.color && (
        <mesh position={[cx, base + (lvl > 0 ? 0.002 : 0.082), cz]} rotation-x={-Math.PI / 2}>
          <planeGeometry args={[w * 0.999, h * 0.999]} />
          <meshStandardMaterial color={el.color} transparent opacity={0.18} depthWrite={false} />
        </mesh>
      )}
      {showRoof && (
        <Anim stage={6} level={0} pivot={[cx, base + rh, cz]} mode="pop">
          {roofStyle === 'gable'
            ? <GableRoof x={x} y={y} w={w} h={h} top={base + rh} s={s} onClick={onClick} />
            : <FlatRoof x={x} y={y} w={w} h={h} top={base + rh} s={s} onClick={onClick} />}
        </Anim>
      )}
      <pointLight ref={light} position={[cx, base + rh - 0.35, cz]} intensity={0} distance={Math.max(w, h) * 1.8} decay={1.6} color="#ffd59a" />
      {showLabels && <Label text={el.name} position={[cx, base + 0.9, cz]} />}
    </group>
  )
}

function roofMap(s, w, h) {
  const [name, scale] = ROOF_TEXTURE[s.roof_material] || ROOF_TEXTURE.tiles
  return texture(name, { color: s.roof_color, w, h, scale })
}

function FlatRoof({ x, y, w, h, top, s, onClick }) {
  return (
    <group onClick={onClick}>
      <mesh position={[x + w / 2, top + 0.1, y + h / 2]} castShadow receiveShadow>
        <boxGeometry args={[w + 0.5, 0.2, h + 0.5]} />
        <meshStandardMaterial color="#ffffff" map={texture('concrete', { color: '#c9c6bf', w, h, scale: 4 })} roughness={0.95} />
      </mesh>
      {/* parapet */}
      {[[x + w / 2, y - 0.2, w + 0.5, 0.1], [x + w / 2, y + h + 0.2, w + 0.5, 0.1], [x - 0.2, y + h / 2, 0.1, h + 0.5], [x + w + 0.2, y + h / 2, 0.1, h + 0.5]].map(([px, pz, sx, sz], i) => (
        <mesh key={i} position={[px, top + 0.45, pz]} castShadow>
          <boxGeometry args={[sx, 0.5, sz]} />
          <meshStandardMaterial color={s.roof_color} roughness={0.9} />
        </mesh>
      ))}
    </group>
  )
}

function GableRoof({ x, y, w, h, top, s, onClick }) {
  const along = w >= h
  const span = along ? h : w
  const len = (along ? w : h) + 0.6
  const rise = Math.max(span * 0.35, 1)
  const geo = useMemo(() => {
    const shape = new THREE.Shape()
    const half = span / 2 + 0.35
    shape.moveTo(-half, 0)
    shape.lineTo(half, 0)
    shape.lineTo(0, rise)
    shape.closePath()
    return new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false })
  }, [span, len, rise])
  const map = roofMap(s, 1, 1)
  const mat = <meshStandardMaterial color="#ffffff" map={map} roughness={0.8} />
  return along ? (
    <mesh geometry={geo} position={[x - 0.3, top, y + h / 2]} rotation-y={Math.PI / 2} castShadow receiveShadow onClick={onClick}>{mat}</mesh>
  ) : (
    <mesh geometry={geo} position={[x + w / 2, top, y - 0.3]} castShadow receiveShadow onClick={onClick}>{mat}</mesh>
  )
}

function Door({ el, base, sel, onClick }) {
  const ref = useRef()
  const [[x1, y1]] = openingEnds(el)
  const w = num(el.width, 0.9)
  const a = (num(el.rotation) * Math.PI) / 180
  const dir = el.swing === 'right' ? 1 : -1
  const dh = num(el.height, DOOR_H)
  // doors open gently when hovered
  const target = useRef(0.35)
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += (dir * target.current * 1.6 - ref.current.rotation.y) * Math.min(1, dt * 4)
  })
  return (
    <group position={[x1, base, y1]} rotation-y={-a} onClick={onClick}
      onPointerOver={() => { target.current = 1 }} onPointerOut={() => { target.current = 0.35 }}>
      {/* frame */}
      <B p={[w / 2, dh + 0.04, 0]} s={[w + 0.1, 0.08, 0.22]} c="#f1ede6" />
      <group ref={ref}>
        <B p={[w / 2, dh / 2, 0]} s={[w - 0.02, dh - 0.02, 0.045]} c={el.color || '#8a5a2b'} map={texture('wood', { color: el.color || '#8a5a2b', w: 1, h: 2, scale: 1.2 })} sel={sel} rough={0.6} />
        <B p={[w - 0.1, 1.0, 0.05]} s={[0.12, 0.025, 0.04]} c="#c8c8c8" metal={0.9} rough={0.25} cast={false} />
      </group>
    </group>
  )
}

function Window({ el, base, sel, onClick }) {
  const ctx = useAnim()
  const glass = useRef()
  const [[x1, y1], [x2, y2]] = openingEnds(el)
  const w = num(el.width, 1.5)
  const a = (num(el.rotation) * Math.PI) / 180
  const sill = num(el.sill, 0.9)
  const wh = num(el.height, 1.3)
  useFrame(() => {
    if (glass.current) glass.current.emissiveIntensity = sel ? 0.5 : ctx.night.current * 0.9
  })
  return (
    <group position={[(x1 + x2) / 2, base + sill + wh / 2, (y1 + y2) / 2]} rotation-y={-a} onClick={onClick}>
      <mesh>
        <boxGeometry args={[w, wh, 0.03]} />
        <meshPhysicalMaterial ref={glass} color="#bfdcf2" transparent opacity={0.32} roughness={0.03} metalness={0.2} envMapIntensity={1.5}
          emissive={sel ? SEL : '#ffc777'} emissiveIntensity={0} />
      </mesh>
      {[[0, wh / 2, w + 0.06, 0.06], [0, -wh / 2, w + 0.06, 0.06], [-w / 2, 0, 0.06, wh], [w / 2, 0, 0.06, wh], [0, 0, 0.04, wh]].map(([px, py, fw, fh], i) => (
        <B key={i} p={[px, py, 0]} s={[fw, fh, 0.09]} c="#f7f7f5" cast={false} rough={0.5} />
      ))}
      <B p={[0, -wh / 2 - 0.05, 0.08]} s={[w + 0.2, 0.05, 0.22]} c="#d8d3ca" cast={false} />
    </group>
  )
}

function Stair({ el, base, sel, onClick, H }) {
  const x = num(el.x), y = num(el.y), w = num(el.w, 1), h = num(el.h, 3)
  const n = Math.max(2, num(el.steps, 16))
  const vertical = h >= w
  const run = (vertical ? h : w) / n
  const rise = H / n
  return (
    <group onClick={onClick}>
      {Array.from({ length: n }, (_, i) => {
        const pos = vertical
          ? [x + w / 2, base + rise * (i + 0.5), y + h - run * (i + 0.5)]
          : [x + run * (i + 0.5), base + rise * (i + 0.5), y + h / 2]
        return <B key={i} p={pos} s={vertical ? [w, rise, run] : [run, rise, h]} c="#d8d2c6" sel={sel} map={texture('wood', { w: 1, h: 0.3, scale: 1.6 })} />
      })}
      {/* handrail */}
      <mesh position={vertical ? [x + w - 0.05, base + H / 2 + 0.9, y + h / 2] : [x + w / 2, base + H / 2 + 0.9, y + h - 0.05]}
        rotation={vertical ? [Math.atan2(H, h), 0, 0] : [0, 0, -Math.atan2(H, w)]}>
        <boxGeometry args={vertical ? [0.05, 0.05, Math.hypot(H, h)] : [Math.hypot(H, w), 0.05, 0.05]} />
        <meshStandardMaterial color="#555" metalness={0.8} roughness={0.3} />
      </mesh>
    </group>
  )
}

// ----------------------------------------------------------------- structure
function Column({ el, base, sel, onClick, H }) {
  const x = num(el.x), y = num(el.y), w = num(el.w, 0.23), h = num(el.h, 0.3)
  const bottom = levelOf(el) === 0 ? -0.6 : 0
  return (
    <group onClick={onClick}>
      <B p={[x + w / 2, base + (H + bottom) / 2, y + h / 2]} s={[w, H - bottom, h]} c="#9aa1a8" sel={sel} map={texture('concrete', { color: '#a4a9ad', w: 1, h: 3, scale: 2 })} />
    </group>
  )
}

function Beam({ el, base, sel, onClick, H }) {
  const x1 = num(el.x1), y1 = num(el.y1), x2 = num(el.x2), y2 = num(el.y2)
  const len = Math.hypot(x2 - x1, y2 - y1)
  const d = num(el.depth, 0.45), wd = num(el.width, 0.23)
  return (
    <mesh position={[(x1 + x2) / 2, base + H - d / 2, (y1 + y2) / 2]} rotation-y={-Math.atan2(y2 - y1, x2 - x1)} castShadow onClick={onClick}>
      <boxGeometry args={[len, d, wd]} />
      <Mat color="#ffffff" map={texture('concrete', { color: '#8f969c', w: len, h: d, scale: 2 })} sel={sel} />
    </mesh>
  )
}

function Footing({ el, sel, onClick }) {
  const x = num(el.x), y = num(el.y), w = num(el.w, 1.5), h = num(el.h, 1.5)
  const depth = num(el.depth, 1.5)
  return (
    <group onClick={onClick}>
      <B p={[x + w / 2, -depth + 0.2, y + h / 2]} s={[w, 0.4, h]} c="#7d838a" sel={sel} />
      <mesh position={[x + w / 2, -depth + 0.55, y + h / 2]} castShadow>
        <cylinderGeometry args={[Math.min(w, h) * 0.28, Math.min(w, h) * 0.55, 0.3, 4, 1]} />
        <Mat color="#868c92" sel={sel} />
      </mesh>
      <B p={[x + w / 2, (-depth + 0.7) / 2, y + h / 2]} s={[0.3, depth - 0.7, 0.3]} c="#9aa1a8" sel={sel} />
    </group>
  )
}

// ----------------------------------------------------------------- furniture
function Furniture({ el, base, sel, onClick }) {
  const k = FURNITURE_KINDS[el.kind] || { z: 0.8, color: '#ccc' }
  const x = num(el.x), y = num(el.y), w = num(el.w, 1), d = num(el.h, 1)
  const z = num(el.height, k.z)
  const c = el.color || k.color
  const r = (-num(el.rotation) * Math.PI) / 180
  const wood = texture('wood', { color: c, w: 1, h: 1, scale: 1.2 })
  const legs = (hh, inset = 0.05, col = '#5b4330') =>
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
      <B key={`l${i}`} p={[sx * (w / 2 - inset), hh / 2, sz * (d / 2 - inset)]} s={[0.05, hh, 0.05]} c={col} sel={sel} />
    ))
  let body
  switch (el.kind) {
    case 'bed':
      body = <>
        <B p={[0, 0.17, 0]} s={[w, 0.3, d]} c="#7a5a3d" map={wood} sel={sel} />
        <B p={[0, 0.42, 0.05]} s={[w - 0.06, 0.22, d - 0.12]} c="#f4f1ea" sel={sel} rough={1} />
        <B p={[0, 0.56, d * 0.18]} s={[w - 0.02, 0.07, d * 0.62]} c={el.color || '#8fa7c0'} sel={sel} rough={1} />
        {[-1, 1].map((sx) => <B key={sx} p={[sx * w / 4, 0.6, -d / 2 + 0.3]} s={[w / 2 - 0.12, 0.12, 0.35]} c="#ffffff" sel={sel} rough={1} />)}
        <B p={[0, 0.6, -d / 2 + 0.03]} s={[w, 1.0, 0.06]} c="#6b4c33" map={wood} sel={sel} />
      </>
      break
    case 'sofa':
    case 'armchair':
      body = <>
        <B p={[0, 0.22, 0.05]} s={[w, 0.3, d - 0.1]} c={c} sel={sel} rough={1} />
        <B p={[0, 0.5, -d / 2 + 0.12]} s={[w, 0.6, 0.22]} c={c} sel={sel} rough={1} />
        {[-1, 1].map((sx) => <B key={sx} p={[sx * (w / 2 - 0.09), 0.38, 0.05]} s={[0.18, 0.46, d - 0.1]} c={c} sel={sel} rough={1} />)}
        {el.kind === 'sofa' && [-1, 0, 1].map((i) => <B key={i} p={[i * (w - 0.4) / 3, 0.42, 0.08]} s={[(w - 0.4) / 3 - 0.03, 0.1, d - 0.35]} c={new THREE.Color(c).offsetHSL(0, 0, 0.06).getStyle()} sel={sel} rough={1} />)}
      </>
      break
    case 'table':
    case 'desk':
    case 'coffee_table':
      body = <>
        <B p={[0, z - 0.025, 0]} s={[w, 0.05, d]} c={c} map={wood} sel={sel} rough={0.5} />
        {legs(z - 0.05)}
        {el.kind === 'table' && [-1, 1].flatMap((sz) => [-0.25, 0.25].map((fx) => (
          <group key={`${sz}${fx}`} position={[fx * w, 0, sz * (d / 2 + 0.3)]} rotation-y={sz > 0 ? Math.PI : 0}>
            <B p={[0, 0.45, 0]} s={[0.42, 0.04, 0.42]} c="#6b4c33" sel={sel} />
            <B p={[0, 0.7, -0.19]} s={[0.42, 0.5, 0.04]} c="#6b4c33" sel={sel} />
            {[[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]].map(([lx, lz], i) => <B key={i} p={[lx, 0.22, lz]} s={[0.035, 0.44, 0.035]} c="#4a3524" />)}
          </group>
        )))}
      </>
      break
    case 'chair':
      body = <>
        <B p={[0, 0.45, 0]} s={[w, 0.04, d]} c={c} sel={sel} />
        <B p={[0, 0.7, -d / 2 + 0.02]} s={[w, 0.5, 0.04]} c={c} sel={sel} />
        {legs(0.44, 0.03)}
      </>
      break
    case 'wardrobe':
    case 'bookshelf':
    case 'dresser':
    case 'nightstand':
      body = <>
        <B p={[0, z / 2, 0]} s={[w, z, d]} c={c} map={wood} sel={sel} rough={0.6} />
        {el.kind === 'bookshelf'
          ? Array.from({ length: 4 }, (_, i) => Array.from({ length: 6 }, (_, j) => (
            <B key={`${i}${j}`} p={[-w / 2 + 0.12 + j * (w - 0.2) / 6, 0.2 + i * (z / 4.3), d / 2 + 0.01]} s={[0.08, 0.28, 0.04]} c={['#b64e3c', '#2f5d8a', '#e2b33d', '#3f7d58', '#6c4b8b', '#d8d2c4'][(i + j) % 6]} cast={false} />
          )))
          : [-1, 1].slice(0, el.kind === 'nightstand' ? 1 : 2).map((sx) => <B key={sx} p={[el.kind === 'nightstand' ? 0 : sx * w / 4, z * 0.6, d / 2 + 0.005]} s={[0.03, 0.12, 0.02]} c="#c9c9c9" metal={0.9} rough={0.3} cast={false} />)}
      </>
      break
    case 'rug':
      body = <mesh position={[0, 0.012, 0]} rotation-x={-Math.PI / 2} receiveShadow><planeGeometry args={[w, d]} /><Mat color={c} map={texture('carpet', { color: c, w, h: d, scale: 2 })} sel={sel} rough={1} /></mesh>
      break
    case 'floor_lamp':
      body = <>
        <B p={[0, 0.02, 0]} s={[0.3, 0.04, 0.3]} c="#333" metal={0.7} />
        <B p={[0, 0.8, 0]} s={[0.03, 1.55, 0.03]} c="#333" metal={0.7} />
        <mesh position={[0, 1.55, 0]}><cylinderGeometry args={[0.15, 0.22, 0.3, 20, 1, true]} /><meshStandardMaterial color={c} emissive="#ffd08a" emissiveIntensity={0.6} side={THREE.DoubleSide} /></mesh>
      </>
      break
    case 'kitchen_counter':
    case 'kitchen_island':
      body = <>
        <B p={[0, 0.43, 0]} s={[w, 0.86, d]} c={c} sel={sel} map={wood} />
        <B p={[0, 0.885, 0]} s={[w + 0.03, 0.04, d + 0.03]} c="#2f2f33" map={texture('marble', { color: '#3a3a40', w, h: d, scale: 1.5 })} rough={0.2} sel={sel} />
      </>
      break
    case 'stove':
      body = <>
        <B p={[0, 0.43, 0]} s={[w, 0.86, d]} c="#d9d4cc" sel={sel} />
        <B p={[0, 0.89, 0]} s={[w, 0.03, d]} c="#151515" rough={0.2} sel={sel} />
        {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => <mesh key={i} position={[sx * w / 4, 0.91, sz * d / 4]}><cylinderGeometry args={[0.08, 0.08, 0.01, 16]} /><meshStandardMaterial color="#444" /></mesh>)}
      </>
      break
    case 'fridge':
    case 'washing_machine':
      body = <>
        <B p={[0, z / 2, 0]} s={[w, z, d]} c={c} sel={sel} rough={0.3} metal={0.3} />
        {el.kind === 'fridge'
          ? <B p={[w / 2 - 0.08, z * 0.6, d / 2 + 0.02]} s={[0.02, 0.5, 0.03]} c="#999" metal={0.9} cast={false} />
          : <mesh position={[0, z * 0.45, d / 2 + 0.01]} rotation-x={Math.PI / 2}><cylinderGeometry args={[w * 0.3, w * 0.3, 0.02, 24]} /><meshStandardMaterial color="#9fb8c8" metalness={0.5} roughness={0.1} /></mesh>}
      </>
      break
    case 'toilet':
      body = <>
        <mesh position={[0, 0.2, 0.08]} castShadow><cylinderGeometry args={[0.19, 0.16, 0.4, 20]} /><Mat color="#ffffff" sel={sel} rough={0.2} /></mesh>
        <B p={[0, 0.45, -d / 2 + 0.1]} s={[w, 0.4, 0.18]} c="#ffffff" sel={sel} rough={0.2} />
      </>
      break
    case 'sink':
      body = <>
        <B p={[0, 0.4, 0]} s={[w, 0.8, d]} c="#e9e4dc" sel={sel} map={wood} />
        <B p={[0, 0.83, 0]} s={[w, 0.06, d]} c="#ffffff" sel={sel} rough={0.15} />
        <B p={[0, 1.0, -d / 2 + 0.05]} s={[0.03, 0.25, 0.03]} c="#c9c9c9" metal={0.9} rough={0.2} cast={false} />
      </>
      break
    case 'bathtub':
      body = <>
        <B p={[0, 0.27, 0]} s={[w, 0.55, d]} c="#ffffff" sel={sel} rough={0.15} />
        <B p={[0, 0.5, 0]} s={[w - 0.12, 0.08, d - 0.12]} c="#9fd3ef" rough={0.05} cast={false} transparent opacity={0.8} />
      </>
      break
    case 'shower':
      body = <>
        <B p={[0, 0.03, 0]} s={[w, 0.06, d]} c="#e9eef2" sel={sel} rough={0.2} />
        <mesh position={[0, 1.05, d / 2]}><boxGeometry args={[w, 2, 0.01]} /><meshPhysicalMaterial color="#d6ecf7" transparent opacity={0.25} roughness={0.02} /></mesh>
        <B p={[0, 2.0, -d / 2 + 0.15]} s={[0.2, 0.02, 0.2]} c="#c9c9c9" metal={0.9} cast={false} />
      </>
      break
    case 'tv':
      body = <>
        <B p={[0, 0.25, 0]} s={[w, 0.5, d]} c="#3b3b3b" map={wood} sel={sel} />
        <B p={[0, 0.95, 0]} s={[w * 0.9, 0.6, 0.04]} c="#0c0c0e" rough={0.1} sel={sel} emissive="#16324f" emissiveIntensity={0.4} />
      </>
      break
    case 'plant_pot':
      body = <>
        <mesh position={[0, 0.2, 0]} castShadow><cylinderGeometry args={[w * 0.35, w * 0.27, 0.4, 16]} /><Mat color="#b5643f" sel={sel} /></mesh>
        <mesh position={[0, 0.7, 0]} castShadow><icosahedronGeometry args={[w * 0.5, 1]} /><Mat color="#4f8a3c" sel={sel} flatShading /></mesh>
      </>
      break
    case 'car':
      body = <>
        <B p={[0, 0.5, 0]} s={[w, 0.6, d]} c={c} sel={sel} rough={0.25} metal={0.6} />
        <B p={[0, 1.05, -d * 0.05]} s={[w * 0.86, 0.5, d * 0.5]} c="#1d2633" sel={sel} rough={0.1} metal={0.5} />
        {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
          <mesh key={i} position={[sx * w / 2, 0.33, sz * d * 0.32]} rotation-z={Math.PI / 2} castShadow>
            <cylinderGeometry args={[0.33, 0.33, 0.22, 20]} /><meshStandardMaterial color="#1a1a1a" roughness={0.9} />
          </mesh>
        ))}
      </>
      break
    default:
      body = <B p={[0, z / 2, 0]} s={[w, z, d]} c={c} sel={sel} />
  }
  return <group position={[x + w / 2, base + 0.08, y + d / 2]} rotation-y={r} onClick={onClick}>{body}</group>
}

// ----------------------------------------------------------------- landscape
const LEAF = {
  summer: { deciduous: '#4f9440', fruit: '#4d8f35', flowering: '#e59bbd', conifer: '#2f6b3a', palm: '#5e9e3e' },
  spring: { deciduous: '#7cbf4a', fruit: '#f3d1dc', flowering: '#f2a7c7', conifer: '#3a7a44', palm: '#5e9e3e' },
  autumn: { deciduous: '#d9782d', fruit: '#c9a23a', flowering: '#c95b3a', conifer: '#2f6b3a', palm: '#6e9a3e' },
  winter: { deciduous: null, fruit: null, flowering: null, conifer: '#2c5a37', palm: '#5e8e3e' },
}

function useSway(phase, amount = 0.025) {
  const ref = useRef()
  const ctx = useAnim()
  useFrame(({ clock }) => {
    if (!ref.current) return
    const t = clock.elapsedTime
    const wind = ctx.wind.current
    ref.current.rotation.z = Math.sin(t * 1.3 + phase) * amount * wind
    ref.current.rotation.x = Math.cos(t * 0.9 + phase * 1.7) * amount * 0.6 * wind
  })
  return ref
}

function Tree({ el, base, sel, onClick, season }) {
  const r = num(el.radius, 1.8)
  const Ht = num(el.height, r * 2.6)
  const x = num(el.x), z = num(el.y)
  const kind = el.kind || 'deciduous'
  const phase = (x * 13.1 + z * 7.7) % 6.28
  const sway = useSway(phase)
  const leaf = (LEAF[season] || LEAF.summer)[kind] ?? null
  const bark = texture('wood', { color: '#5a3d26', w: 0.5, h: 2, scale: 1 })
  const blobs = useMemo(() => {
    const out = []
    let s = Math.abs(Math.floor(phase * 1000)) + 1
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < 6; i++) {
      const a = rnd() * Math.PI * 2
      out.push([Math.cos(a) * r * 0.45 * rnd(), Ht - r * (0.6 + rnd() * 0.5), Math.sin(a) * r * 0.45 * rnd(), r * (0.45 + rnd() * 0.3)])
    }
    return out
  }, [r, Ht, phase])

  if (kind === 'palm') {
    return (
      <group position={[x, base, z]} onClick={onClick}>
        <group ref={sway}>
          <mesh position={[0, Ht / 2, 0]} castShadow><cylinderGeometry args={[0.13, 0.22, Ht, 10]} /><Mat color="#8b6b4a" map={bark} sel={sel} /></mesh>
          {Array.from({ length: 9 }, (_, i) => {
            const a = (i / 9) * Math.PI * 2
            return (
              <group key={i} position={[0, Ht, 0]} rotation={[0, -a, 0]}>
                <mesh position={[r * 0.5, -0.25, 0]} rotation-z={-0.45} castShadow>
                  <boxGeometry args={[r * 1.05, 0.03, 0.5]} />
                  <Mat color={leaf || '#5e9e3e'} sel={sel} />
                </mesh>
              </group>
            )
          })}
        </group>
      </group>
    )
  }
  return (
    <group position={[x, base, z]} onClick={onClick}>
      <group ref={sway}>
        <mesh position={[0, Ht * 0.3, 0]} castShadow><cylinderGeometry args={[0.1, 0.2, Ht * 0.6, 10]} /><Mat color="#6b4a2b" map={bark} sel={sel} /></mesh>
        {kind === 'conifer' ? (
          [0, 1, 2].map((i) => (
            <mesh key={i} position={[0, Ht * (0.4 + i * 0.2), 0]} castShadow>
              <coneGeometry args={[r * (1 - i * 0.25), Ht * 0.45, 12]} />
              <Mat color={leaf} sel={sel} flatShading />
            </mesh>
          ))
        ) : leaf ? (
          blobs.map(([bx, by, bz, br], i) => (
            <mesh key={i} position={[bx, by, bz]} castShadow>
              <icosahedronGeometry args={[br, 1]} />
              <Mat color={new THREE.Color(leaf).offsetHSL(0, 0, (i % 3 - 1) * 0.04).getStyle()} sel={sel} flatShading rough={0.9} />
            </mesh>
          ))
        ) : (
          // winter: bare branches
          [0, 1, 2, 3, 4].map((i) => (
            <mesh key={i} position={[0, Ht * 0.65, 0]} rotation={[0.6, (i / 5) * Math.PI * 2, 0]}>
              <cylinderGeometry args={[0.03, 0.06, r * 1.2, 5]} />
              <Mat color="#5a3d26" sel={sel} />
            </mesh>
          ))
        )}
        {kind === 'fruit' && leaf && [0, 1, 2, 3, 4, 5, 6].map((i) => (
          <mesh key={`f${i}`} position={[Math.cos(i * 1.1) * r * 0.75, Ht - r * 0.9 + Math.sin(i * 2.3) * r * 0.35, Math.sin(i * 1.1) * r * 0.75]}>
            <sphereGeometry args={[0.11, 10, 8]} /><meshStandardMaterial color="#f08a24" roughness={0.5} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

function Shrub({ el, base, sel, onClick, season }) {
  const r = num(el.radius, 0.6)
  const sway = useSway(num(el.x) + num(el.y), 0.04)
  const color = season === 'autumn' ? '#9a8a3a' : el.color || '#6aa84f'
  return (
    <group position={[num(el.x), base, num(el.y)]} onClick={onClick}>
      <group ref={sway}>
        {[[0, 0, 0, 1], [r * 0.4, 0, r * 0.2, 0.7], [-r * 0.35, 0, -r * 0.25, 0.75]].map(([dx, , dz, k], i) => (
          <mesh key={i} position={[dx, r * 0.55 * k, dz]} scale={[1, 0.8, 1]} castShadow>
            <icosahedronGeometry args={[r * k, 1]} />
            <Mat color={new THREE.Color(color).offsetHSL(0, 0, (i - 1) * 0.04).getStyle()} sel={sel} flatShading />
          </mesh>
        ))}
      </group>
    </group>
  )
}

function Flat({ el, base, sel, onClick, color, y: dy, tex, scale }) {
  const x = num(el.x), y = num(el.y), w = num(el.w, 1), h = num(el.h, 1)
  return (
    <mesh position={[x + w / 2, base + dy, y + h / 2]} rotation-x={-Math.PI / 2} receiveShadow onClick={onClick}>
      <planeGeometry args={[w, h]} />
      <Mat color="#ffffff" map={texture(tex, { color, w, h, scale })} sel={sel} rough={0.95} />
    </mesh>
  )
}

function GardenBed({ el, base, sel, onClick }) {
  const x = num(el.x), y = num(el.y), w = num(el.w, 1), h = num(el.h, 1)
  const n = Math.min(90, Math.floor(w * h * 3.5))
  const veg = /veg|herb|tomato|vegetable/i.test(el.plants || '')
  return (
    <group onClick={onClick}>
      <B p={[x + w / 2, base + 0.15, y + h / 2]} s={[w, 0.3, h]} c="#8d6a4a" map={texture('wood', { color: '#8d6a4a', w, h: 0.3, scale: 1.2 })} sel={sel} />
      <mesh position={[x + w / 2, base + 0.305, y + h / 2]} rotation-x={-Math.PI / 2}><planeGeometry args={[w - 0.1, h - 0.1]} /><meshStandardMaterial map={texture('soil', { w, h, scale: 1.5 })} /></mesh>
      {Array.from({ length: n }, (_, i) => {
        const px = x + 0.15 + ((i * 0.6180339) % 1) * (w - 0.3)
        const pz = y + 0.15 + ((i * 0.381966 + 0.37 * (i % 3)) % 1) * (h - 0.3)
        return (
          <group key={i} position={[px, base + 0.3, pz]}>
            <mesh position={[0, 0.12, 0]}><cylinderGeometry args={[0.01, 0.015, 0.24, 4]} /><meshStandardMaterial color="#3f7d32" /></mesh>
            <mesh position={[0, 0.26, 0]}>
              <sphereGeometry args={[veg ? 0.12 : 0.08, 8, 6]} />
              <meshStandardMaterial color={veg ? ['#3f8f3a', '#e0412e', '#5aa84a', '#f2b234'][i % 4] : ['#e86a92', '#f5c542', '#ffffff', '#b07ee8', '#ff7f50'][i % 5]} />
            </mesh>
          </group>
        )
      })}
    </group>
  )
}

function Pool({ el, base, sel, onClick }) {
  const x = num(el.x), y = num(el.y), w = num(el.w, 4), h = num(el.h, 8)
  const c = 0.35
  const water = useMemo(() => {
    const t = texture('water', { w, h, scale: 3 })?.clone()
    if (t) t.needsUpdate = true
    return t
  }, [w, h])
  useFrame((_, dt) => {
    if (water) { water.offset.x += dt * 0.025; water.offset.y += dt * 0.012 }
  })
  return (
    <group onClick={onClick}>
      <mesh position={[x + w / 2, base + 0.05, y + h / 2]} rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[w, h]} />
        <meshPhysicalMaterial map={water} color="#ffffff" roughness={0.04} metalness={0.15} clearcoat={1} transparent opacity={0.92}
          emissive={sel ? SEL : '#0a3a55'} emissiveIntensity={sel ? 0.4 : 0.15} />
      </mesh>
      {[[x + w / 2, y - c / 2, w + 2 * c, c], [x + w / 2, y + h + c / 2, w + 2 * c, c], [x - c / 2, y + h / 2, c, h], [x + w + c / 2, y + h / 2, c, h]].map(([px, pz, sx, sz], i) => (
        <B key={i} p={[px, base + 0.07, pz]} s={[sx, 0.14, sz]} c="#efe9de" map={texture('stone', { color: '#e9e2d4', w: sx, h: sz, scale: 1.5 })} />
      ))}
    </group>
  )
}

function Hedge({ el, base, sel, onClick, season }) {
  const x1 = num(el.x1), y1 = num(el.y1), x2 = num(el.x2), y2 = num(el.y2)
  const len = Math.hypot(x2 - x1, y2 - y1)
  const ht = num(el.height, 1.2), th = num(el.thickness, 0.6)
  const color = season === 'autumn' ? '#5f7d32' : '#3f7d32'
  return (
    <mesh position={[(x1 + x2) / 2, base + ht / 2, (y1 + y2) / 2]} rotation-y={-Math.atan2(y2 - y1, x2 - x1)} castShadow receiveShadow onClick={onClick}>
      <boxGeometry args={[len + th, ht, th, Math.max(2, Math.round(len * 2)), 4, 2]} />
      <Mat color="#ffffff" map={texture('grass', { color, w: len, h: ht, scale: 1 })} sel={sel} rough={1} />
    </mesh>
  )
}

function Fence({ el, base, sel, onClick }) {
  const x1 = num(el.x1), y1 = num(el.y1), x2 = num(el.x2), y2 = num(el.y2)
  const len = Math.hypot(x2 - x1, y2 - y1)
  const ht = num(el.height, 1.6)
  const n = Math.max(2, Math.round(len / 2) + 1)
  const ang = -Math.atan2(y2 - y1, x2 - x1)
  const c = el.color || '#8a6a4a'
  return (
    <group position={[(x1 + x2) / 2, base, (y1 + y2) / 2]} rotation-y={ang} onClick={onClick}>
      {Array.from({ length: n }, (_, i) => <B key={i} p={[-len / 2 + (i * len) / (n - 1), ht / 2, 0]} s={[0.1, ht, 0.1]} c={c} sel={sel} />)}
      {[0.3, ht * 0.55, ht - 0.15].map((hy, i) => <B key={`r${i}`} p={[0, hy, 0]} s={[len, 0.08, 0.04]} c={c} sel={sel} map={texture('wood', { color: c, w: len, h: 0.1, scale: 1.6 })} />)}
    </group>
  )
}

function Site({ el, base }) {
  const x = num(el.x), y = num(el.y), w = num(el.w), h = num(el.h)
  const pts = [[x, base + 0.06, y], [x + w, base + 0.06, y], [x + w, base + 0.06, y + h], [x, base + 0.06, y + h], [x, base + 0.06, y]]
  return <Line points={pts} color="#c0662d" lineWidth={2} dashed dashSize={0.6} gapSize={0.3} userData={{ noExport: true }} />
}

// Room name label: a camera-facing sprite drawn on a canvas (no DOM nodes, crisp at any zoom).
const labelCache = new Map()
function labelTexture(text) {
  if (labelCache.has(text)) return labelCache.get(text)
  const scale = 4
  const c = document.createElement('canvas')
  const ctx = c.getContext('2d')
  const font = `600 ${13 * scale}px "Inter Variable", Inter, system-ui, sans-serif`
  ctx.font = font
  const w = Math.ceil(ctx.measureText(text).width) + 22 * scale
  const h = 26 * scale
  c.width = w
  c.height = h
  ctx.font = font
  ctx.fillStyle = 'rgba(17,24,39,0.78)'
  ctx.beginPath()
  ctx.roundRect(0, 0, w, h, h / 2)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  ctx.fillText(text, w / 2, h / 2 + scale)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  const out = { tex, aspect: w / h }
  labelCache.set(text, out)
  return out
}

function Label({ text, position }) {
  const { tex, aspect } = useMemo(() => labelTexture(text || ''), [text])
  const h = 0.42
  return (
    <sprite position={position} scale={[h * aspect, h, 1]} renderOrder={10} userData={{ noExport: true }}>
      <spriteMaterial map={tex} depthTest={false} transparent toneMapped={false} />
    </sprite>
  )
}
