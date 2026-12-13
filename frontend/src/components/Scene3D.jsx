import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { Html, Line, OrbitControls, Sky } from '@react-three/drei'
import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import {
  DEFAULT_SETTINGS, FLOOR_COLORS, FURNITURE_KINDS, PATH_COLORS, drawingBounds, levelOf, num,
  openingEnds, openingsOnSegment, wallSegments,
} from '../lib/drawing'

const DOOR_H = 2.1
const SLAB = 0.2

const Scene3D = forwardRef(function Scene3D({ drawing, selected, onSelect, camera, cameraNonce, showLabels, maxLevel }, ref) {
  const modelRef = useRef()
  const glRef = useRef()
  const s = { ...DEFAULT_SETTINGS, ...drawing.settings }

  useImperativeHandle(ref, () => ({
    async exportGLB() {
      const exporter = new GLTFExporter()
      // Fat dashed lines (site outline) are screen-space helpers; keep them out of the model file.
      const hidden = []
      modelRef.current.traverse((o) => {
        if (o.userData?.noExport && o.visible) { o.visible = false; hidden.push(o) }
      })
      try {
        const res = await exporter.parseAsync(modelRef.current, { binary: true, onlyVisible: true })
        return new Blob([res], { type: 'model/gltf-binary' })
      } finally {
        hidden.forEach((o) => { o.visible = true })
      }
    },
    snapshot() {
      return glRef.current?.domElement.toDataURL('image/png')
    },
  }))

  const elements = useMemo(
    () => drawing.elements.filter((e) => maxLevel === undefined || levelOf(e) <= maxLevel),
    [drawing.elements, maxLevel],
  )
  const b = useMemo(() => drawingBounds(drawing.elements), [drawing.elements])
  const t = num(s.time_of_day, 14)
  const night = s.sky === 'night' || t < 6 || t > 19.5
  const sunset = s.sky === 'sunset' || (!night && (t < 8 || t > 17.5))
  const ang = ((Math.min(Math.max(t, 5), 19) - 5) / 14) * Math.PI
  const sun = [Math.cos(ang) * 80, Math.max(Math.sin(ang) * 80, 4), 35]

  return (
    <Canvas
      shadows
      camera={{ position: [b.x + b.w * 1.4, Math.max(b.w, b.h) * 0.9, b.y + b.h * 1.6], fov: 45, near: 0.1, far: 2000 }}
      gl={{ preserveDrawingBuffer: true, antialias: true }}
      onCreated={({ gl }) => { glRef.current = gl }}
      onPointerMissed={(e) => e.button === 0 && onSelect(null)}
    >
      {night ? <color attach="background" args={['#0b1026']} /> : <Sky sunPosition={sun} turbidity={sunset ? 10 : 4} rayleigh={sunset ? 3 : 1} />}
      <ambientLight intensity={night ? 0.15 : 0.55} />
      <hemisphereLight args={[night ? '#223' : '#dfefff', s.ground_color, night ? 0.2 : 0.5]} />
      <directionalLight
        position={night ? [30, 60, 20] : sun}
        intensity={night ? 0.15 : sunset ? 1.4 : 2.2}
        color={sunset ? '#ffb37a' : night ? '#9db4ff' : '#fff6e8'}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-60}
        shadow-camera-right={60}
        shadow-camera-top={60}
        shadow-camera-bottom={-60}
      />
      <CameraRig preset={camera} nonce={cameraNonce} bounds={b} />

      <mesh rotation-x={-Math.PI / 2} position={[b.x + b.w / 2, -0.01, b.y + b.h / 2]} receiveShadow>
        <planeGeometry args={[Math.max(b.w, b.h) * 6 + 100, Math.max(b.w, b.h) * 6 + 100]} />
        <meshStandardMaterial color={s.ground_color} />
      </mesh>

      <group ref={modelRef} name={drawing.name}>
        <Model elements={elements} all={drawing.elements} s={s} selected={selected} onSelect={onSelect} night={night} showLabels={showLabels} />
      </group>
    </Canvas>
  )
})

export default Scene3D

// ---------------------------------------------------------------------------
function CameraRig({ preset, nonce, bounds: b }) {
  const { camera, controls } = useThree()
  useEffect(() => {
    if (!controls) return
    const cx = b.x + b.w / 2, cz = b.y + b.h / 2
    const D = Math.max(b.w, b.h, 8)
    const pos = {
      iso: [cx + D * 0.9, D * 0.8, cz + D * 1.1],
      top: [cx, D * 1.5, cz + 0.01],
      front: [cx, D * 0.35, cz + D * 1.3],
      back: [cx, D * 0.35, cz - D * 1.3],
      left: [cx - D * 1.3, D * 0.35, cz],
      right: [cx + D * 1.3, D * 0.35, cz],
      walk: [cx, 1.6, b.y + b.h + 2],
    }[preset || 'iso'] || [cx + D, D * 0.8, cz + D]
    camera.position.set(...pos)
    controls.target.set(cx, preset === 'walk' ? 1.5 : 0, cz)
    controls.update()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, nonce, controls])
  return <OrbitControls makeDefault maxPolarAngle={Math.PI / 2 - 0.02} enableDamping />
}

function mat(color, sel, extra = {}) {
  return (
    <meshStandardMaterial
      color={color}
      emissive={sel ? '#2f6fed' : '#000000'}
      emissiveIntensity={sel ? 0.45 : 0}
      roughness={0.85}
      {...extra}
    />
  )
}

function Model({ elements, all, s, selected, onSelect, night, showLabels }) {
  const H = num(s.wall_height, 3)
  const base = (el) => levelOf(el) * H
  const sel = new Set(selected)
  const click = (id) => (e) => { e.stopPropagation(); onSelect(id, e.shiftKey) }
  const segs = useMemo(() => wallSegments(elements, s), [elements, s])

  return (
    <>
      {segs.map((seg, i) => (
        <WallSegment key={i} seg={seg} elements={elements} base={seg.level * H} sel={seg.ids.some((id) => sel.has(id))} onClick={click(seg.ids[0])} />
      ))}
      {elements.map((el) => {
        const props = { el, base: base(el), sel: sel.has(el.id), onClick: click(el.id), s, H }
        switch (el.type) {
          case 'room': return <Room key={el.id} {...props} all={all} night={night} showLabels={showLabels} />
          case 'door': return <Door key={el.id} {...props} />
          case 'window': return <Window key={el.id} {...props} />
          case 'furniture': return <Furniture key={el.id} {...props} />
          case 'stair': return <Stair key={el.id} {...props} />
          case 'tree': return <Tree key={el.id} {...props} />
          case 'shrub': return <Shrub key={el.id} {...props} />
          case 'lawn': return <Flat key={el.id} {...props} color="#78b04f" y={0.012} />
          case 'path': return <Flat key={el.id} {...props} color={PATH_COLORS[el.material] || PATH_COLORS.paving} y={0.02} />
          case 'garden_bed': return <GardenBed key={el.id} {...props} />
          case 'pool': return <Pool key={el.id} {...props} />
          case 'hedge': return <LineBox key={el.id} {...props} color="#3f7d32" height={num(el.height, 1.2)} thick={num(el.thickness, 0.6)} />
          case 'fence': return <LineBox key={el.id} {...props} color={el.color || '#8a6a4a'} height={num(el.height, 1.6)} thick={0.08} />
          case 'site': return <Site key={el.id} {...props} />
          default: return null
        }
      })}
    </>
  )
}

function WallSegment({ seg, elements, base, sel, onClick }) {
  const [ax, ay] = seg.a
  const [bx, by] = seg.b
  const len = Math.hypot(bx - ax, by - ay)
  if (len < 0.01) return null
  const ux = (bx - ax) / len, uy = (by - ay) / len
  const rotY = -Math.atan2(uy, ux)
  const H = seg.height
  const pieces = [] // [t0, t1, y0, y1]
  let t = 0
  for (const o of openingsOnSegment(seg, elements)) {
    if (o.t0 > t) pieces.push([t, o.t0, 0, H])
    if (o.el.type === 'door') {
      pieces.push([o.t0, o.t1, num(o.el.height, DOOR_H), H])
    } else {
      const sill = num(o.el.sill, 0.9)
      const top = Math.min(sill + num(o.el.height, 1.3), H - 0.1)
      pieces.push([o.t0, o.t1, 0, sill])
      pieces.push([o.t0, o.t1, top, H])
    }
    t = Math.max(t, o.t1)
  }
  if (t < len) pieces.push([t, len, 0, H])
  // extend solid ends slightly so corners close
  return (
    <group onClick={onClick}>
      {pieces.filter(([t0, t1, y0, y1]) => t1 - t0 > 0.001 && y1 - y0 > 0.001).map(([t0, t1, y0, y1], i) => {
        const ext = (t0 === 0 ? seg.thickness / 2 : 0) + (t1 === len ? seg.thickness / 2 : 0)
        const mid = (t0 + t1) / 2 + ((t1 === len ? seg.thickness / 4 : 0) - (t0 === 0 ? seg.thickness / 4 : 0))
        return (
          <mesh key={i} position={[ax + ux * mid, base + (y0 + y1) / 2, ay + uy * mid]} rotation-y={rotY} castShadow receiveShadow>
            <boxGeometry args={[t1 - t0 + ext, y1 - y0, seg.thickness]} />
            {mat(seg.color, sel)}
          </mesh>
        )
      })}
    </group>
  )
}

function Room({ el, base, sel, onClick, s, H, all, night, showLabels }) {
  const x = num(el.x), y = num(el.y), w = num(el.w), h = num(el.h)
  const lvl = levelOf(el)
  const cx = x + w / 2, cz = y + h / 2
  const floorColor = FLOOR_COLORS[el.floor] || el.color || '#e9e4da'
  const rh = num(el.height, H)
  const covered = all.some((o) => o.type === 'room' && levelOf(o) === lvl + 1 && cx > num(o.x) && cx < num(o.x) + num(o.w) && cz > num(o.y) && cz < num(o.y) + num(o.h))
  const roofStyle = el.roof || s.roof_style
  const showRoof = s.show_roof && !covered && roofStyle !== 'none'
  return (
    <group>
      <mesh position={[cx, base + (lvl > 0 ? -SLAB / 2 : 0.03), cz]} receiveShadow onClick={onClick}>
        <boxGeometry args={[w, lvl > 0 ? SLAB : 0.06, h]} />
        {mat(floorColor, sel)}
      </mesh>
      {el.color && (
        <mesh position={[cx, base + (lvl > 0 ? 0.002 : 0.062), cz]} rotation-x={-Math.PI / 2}>
          <planeGeometry args={[w * 0.999, h * 0.999]} />
          <meshStandardMaterial color={el.color} transparent opacity={0.25} />
        </mesh>
      )}
      {showRoof && (roofStyle === 'gable' ? <GableRoof x={x} y={y} w={w} h={h} top={base + rh} color={s.roof_color} onClick={onClick} /> : (
        <mesh position={[cx, base + rh + 0.1, cz]} castShadow onClick={onClick}>
          <boxGeometry args={[w + 0.5, 0.2, h + 0.5]} />
          <meshStandardMaterial color={s.roof_color} roughness={0.9} />
        </mesh>
      ))}
      {night && <pointLight position={[cx, base + rh - 0.4, cz]} intensity={6} distance={Math.max(w, h) * 1.6} color="#ffd9a0" />}
      {showLabels && (
        <Html position={[cx, base + 0.4, cz]} center distanceFactor={18} zIndexRange={[10, 0]}>
          <div className="label3d">{el.name}</div>
        </Html>
      )}
    </group>
  )
}

function GableRoof({ x, y, w, h, top, color, onClick }) {
  const along = w >= h // ridge runs along x
  const span = along ? h : w
  const len = (along ? w : h) + 0.6
  const geo = useMemo(() => {
    const shape = new THREE.Shape()
    const half = span / 2 + 0.3
    shape.moveTo(-half, 0)
    shape.lineTo(half, 0)
    shape.lineTo(0, Math.max(span * 0.35, 1))
    shape.closePath()
    return new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false })
  }, [span, len])
  return along ? (
    <mesh geometry={geo} position={[x - 0.3, top, y + h / 2]} rotation-y={Math.PI / 2} castShadow onClick={onClick}>
      <meshStandardMaterial color={color} roughness={0.9} />
    </mesh>
  ) : (
    <mesh geometry={geo} position={[x + w / 2, top, y - 0.3]} castShadow onClick={onClick}>
      <meshStandardMaterial color={color} roughness={0.9} />
    </mesh>
  )
}

function Door({ el, base, sel, onClick }) {
  const [[x1, y1]] = openingEnds(el)
  const w = num(el.width, 0.9)
  const a = (num(el.rotation) * Math.PI) / 180
  const swing = (el.swing === 'right' ? 1 : -1) * 0.9 // ~50° open
  const dh = num(el.height, DOOR_H)
  return (
    <group position={[x1, base, y1]} rotation-y={-a} onClick={onClick}>
      <group rotation-y={swing}>
        <mesh position={[w / 2, dh / 2, 0]} castShadow>
          <boxGeometry args={[w, dh, 0.05]} />
          {mat(el.color || '#8a5a2b', sel)}
        </mesh>
      </group>
    </group>
  )
}

function Window({ el, base, sel, onClick }) {
  const [[x1, y1], [x2, y2]] = openingEnds(el)
  const w = num(el.width, 1.5)
  const a = (num(el.rotation) * Math.PI) / 180
  const sill = num(el.sill, 0.9)
  const wh = num(el.height, 1.3)
  return (
    <group position={[(x1 + x2) / 2, base + sill + wh / 2, (y1 + y2) / 2]} rotation-y={-a} onClick={onClick}>
      <mesh>
        <boxGeometry args={[w, wh, 0.03]} />
        <meshPhysicalMaterial color="#a9d4f5" transparent opacity={0.35} roughness={0.05} emissive={sel ? '#2f6fed' : '#000'} emissiveIntensity={sel ? 0.5 : 0} />
      </mesh>
      {[[0, wh / 2, w, 0.05], [0, -wh / 2, w, 0.05], [0, 0, 0.05, wh]].map(([px, py, fw, fh], i) => (
        <mesh key={i} position={[px, py, 0]}>
          <boxGeometry args={[fw, fh, 0.08]} />
          <meshStandardMaterial color="#ffffff" />
        </mesh>
      ))}
    </group>
  )
}

function Furniture({ el, base, sel, onClick }) {
  const k = FURNITURE_KINDS[el.kind] || { z: 0.8, color: '#ccc' }
  const x = num(el.x), y = num(el.y), w = num(el.w, 1), h = num(el.h, 1)
  const z = num(el.height, k.z)
  const color = el.color || k.color
  const r = (-num(el.rotation) * Math.PI) / 180
  let body
  if (el.kind === 'plant_pot') {
    body = (
      <>
        <mesh position={[0, 0.2, 0]} castShadow><cylinderGeometry args={[w * 0.35, w * 0.28, 0.4, 16]} />{mat('#b5643f', sel)}</mesh>
        <mesh position={[0, 0.65, 0]} castShadow><sphereGeometry args={[w * 0.5, 16, 12]} />{mat('#4f8a3c', sel)}</mesh>
      </>
    )
  } else if (el.kind === 'car') {
    body = (
      <>
        <mesh position={[0, 0.45, 0]} castShadow><boxGeometry args={[w, 0.7, h]} />{mat(color, sel)}</mesh>
        <mesh position={[0, 1.05, -h * 0.05]} castShadow><boxGeometry args={[w * 0.85, 0.55, h * 0.5]} />{mat('#2c3440', sel)}</mesh>
      </>
    )
  } else if (el.kind === 'bed') {
    body = (
      <>
        <mesh position={[0, 0.25, 0]} castShadow><boxGeometry args={[w, 0.5, h]} />{mat(color, sel)}</mesh>
        <mesh position={[0, 0.6, -h / 2 + 0.05]} castShadow><boxGeometry args={[w, 0.7, 0.1]} />{mat('#8a6a4a', sel)}</mesh>
        <mesh position={[0, 0.56, -h / 2 + 0.35]}><boxGeometry args={[w * 0.9, 0.12, 0.4]} />{mat('#ffffff', sel)}</mesh>
      </>
    )
  } else if (el.kind === 'sofa') {
    body = (
      <>
        <mesh position={[0, 0.22, 0.05]} castShadow><boxGeometry args={[w, 0.44, h - 0.1]} />{mat(color, sel)}</mesh>
        <mesh position={[0, 0.45, -h / 2 + 0.12]} castShadow><boxGeometry args={[w, 0.9, 0.24]} />{mat(color, sel)}</mesh>
      </>
    )
  } else {
    body = <mesh position={[0, z / 2, 0]} castShadow receiveShadow><boxGeometry args={[w, z, h]} />{mat(color, sel)}</mesh>
  }
  return <group position={[x + w / 2, base + 0.06, y + h / 2]} rotation-y={r} onClick={onClick}>{body}</group>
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
        // steps rise toward -y (or +x), matching the 2D arrow
        const pos = vertical
          ? [x + w / 2, base + rise * (i + 0.5), y + h - run * (i + 0.5)]
          : [x + run * (i + 0.5), base + rise * (i + 0.5), y + h / 2]
        return (
          <mesh key={i} position={pos} castShadow receiveShadow>
            <boxGeometry args={vertical ? [w, rise, run] : [run, rise, h]} />
            {mat('#d8d2c6', sel)}
          </mesh>
        )
      })}
    </group>
  )
}

function Tree({ el, base, sel, onClick }) {
  const r = num(el.radius, 1.8)
  const Ht = num(el.height, r * 2.6)
  const x = num(el.x), z = num(el.y)
  const kind = el.kind || 'deciduous'
  const leaf = { conifer: '#2f6b3a', palm: '#5e9e3e', fruit: '#4d8f35', flowering: '#e59bbd' }[kind] || '#4f9440'
  if (kind === 'palm') {
    return (
      <group position={[x, base, z]} onClick={onClick}>
        <mesh position={[0, Ht / 2, 0]} castShadow><cylinderGeometry args={[0.12, 0.2, Ht, 8]} />{mat('#8b6b4a', sel)}</mesh>
        {Array.from({ length: 7 }, (_, i) => (
          <mesh key={i} position={[Math.cos((i / 7) * Math.PI * 2) * r * 0.45, Ht - 0.1, Math.sin((i / 7) * Math.PI * 2) * r * 0.45]}
            rotation={[0, -(i / 7) * Math.PI * 2, -0.35]} castShadow>
            <boxGeometry args={[r * 0.95, 0.04, 0.45]} />
            {mat(leaf, sel)}
          </mesh>
        ))}
      </group>
    )
  }
  return (
    <group position={[x, base, z]} onClick={onClick}>
      <mesh position={[0, Ht * 0.25, 0]} castShadow><cylinderGeometry args={[0.12, 0.18, Ht * 0.5, 8]} />{mat('#6b4a2b', sel)}</mesh>
      {kind === 'conifer' ? (
        <mesh position={[0, Ht * 0.6, 0]} castShadow><coneGeometry args={[r, Ht * 0.8, 10]} />{mat(leaf, sel)}</mesh>
      ) : (
        <mesh position={[0, Ht - r * 0.85, 0]} scale={[1, 0.85, 1]} castShadow><icosahedronGeometry args={[r, 1]} />{mat(leaf, sel, { flatShading: true })}</mesh>
      )}
      {kind === 'fruit' && [0, 1, 2, 3, 4, 5].map((i) => (
        <mesh key={i} position={[Math.cos(i * 1.1) * r * 0.8, Ht - r * 0.9 + Math.sin(i * 2.3) * r * 0.4, Math.sin(i * 1.1) * r * 0.8]}>
          <sphereGeometry args={[0.12, 8, 6]} /><meshStandardMaterial color="#f08a24" />
        </mesh>
      ))}
    </group>
  )
}

function Shrub({ el, base, sel, onClick }) {
  const r = num(el.radius, 0.6)
  return (
    <mesh position={[num(el.x), base + r * 0.6, num(el.y)]} scale={[1, 0.75, 1]} onClick={onClick} castShadow>
      <icosahedronGeometry args={[r, 1]} />
      {mat(el.color || '#6aa84f', sel, { flatShading: true })}
    </mesh>
  )
}

function Flat({ el, base, sel, onClick, color, y: dy }) {
  const x = num(el.x), y = num(el.y), w = num(el.w, 1), h = num(el.h, 1)
  return (
    <mesh position={[x + w / 2, base + dy, y + h / 2]} rotation-x={-Math.PI / 2} receiveShadow onClick={onClick}>
      <planeGeometry args={[w, h]} />
      {mat(color, sel)}
    </mesh>
  )
}

function GardenBed({ el, base, sel, onClick }) {
  const x = num(el.x), y = num(el.y), w = num(el.w, 1), h = num(el.h, 1)
  const n = Math.min(80, Math.floor(w * h * 3))
  return (
    <group onClick={onClick}>
      <mesh position={[x + w / 2, base + 0.15, y + h / 2]} castShadow receiveShadow>
        <boxGeometry args={[w, 0.3, h]} />
        {mat('#7a5a3a', sel)}
      </mesh>
      {Array.from({ length: n }, (_, i) => (
        <mesh key={i} position={[x + 0.15 + ((i * 0.6180339) % 1) * (w - 0.3), base + 0.4, y + 0.15 + ((i * 0.381966 + 0.37 * (i % 3)) % 1) * (h - 0.3)]}>
          <sphereGeometry args={[0.13, 8, 6]} />
          <meshStandardMaterial color={['#e86a92', '#f5c542', '#ffffff', '#b07ee8', '#5fa84c'][i % 5]} />
        </mesh>
      ))}
    </group>
  )
}

function Pool({ el, base, sel, onClick }) {
  const x = num(el.x), y = num(el.y), w = num(el.w, 4), h = num(el.h, 8)
  const c = 0.3
  return (
    <group onClick={onClick}>
      <mesh position={[x + w / 2, base + 0.04, y + h / 2]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[w, h]} />
        <meshPhysicalMaterial color="#3fa9e0" roughness={0.05} metalness={0.1} transparent opacity={0.9} emissive={sel ? '#2f6fed' : '#000'} emissiveIntensity={sel ? 0.4 : 0} />
      </mesh>
      {[[x + w / 2, y - c / 2, w + 2 * c, c], [x + w / 2, y + h + c / 2, w + 2 * c, c], [x - c / 2, y + h / 2, c, h], [x + w + c / 2, y + h / 2, c, h]].map(([px, pz, sx, sz], i) => (
        <mesh key={i} position={[px, base + 0.06, pz]} receiveShadow castShadow>
          <boxGeometry args={[sx, 0.12, sz]} />
          <meshStandardMaterial color="#efe9de" />
        </mesh>
      ))}
    </group>
  )
}

function LineBox({ el, base, sel, onClick, color, height, thick }) {
  const x1 = num(el.x1), y1 = num(el.y1), x2 = num(el.x2), y2 = num(el.y2)
  const len = Math.hypot(x2 - x1, y2 - y1)
  return (
    <mesh position={[(x1 + x2) / 2, base + height / 2, (y1 + y2) / 2]} rotation-y={-Math.atan2(y2 - y1, x2 - x1)} castShadow receiveShadow onClick={onClick}>
      <boxGeometry args={[len + thick, height, thick]} />
      {mat(color, sel, el.type === 'hedge' ? { flatShading: true } : {})}
    </mesh>
  )
}

function Site({ el, base }) {
  const x = num(el.x), y = num(el.y), w = num(el.w), h = num(el.h)
  const pts = [[x, base + 0.05, y], [x + w, base + 0.05, y], [x + w, base + 0.05, y + h], [x, base + 0.05, y + h], [x, base + 0.05, y]]
  return <Line points={pts} color="#a15c2a" lineWidth={2} dashed dashSize={0.6} gapSize={0.3} userData={{ noExport: true }} />
}
