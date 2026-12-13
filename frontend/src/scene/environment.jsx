// Sun/sky/night lighting, weather particles and the camera rig (presets, tour, walkthrough).
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls, Sky } from '@react-three/drei'
import * as THREE from 'three'
import { sunDirection } from '../lib/sun'
import { levelOf, num, openingEnds } from '../lib/drawing'
import { smoothstep, useAnim } from './anim'

const NIGHT = new THREE.Color('#0b1026')
const DAY_FOG = new THREE.Color('#dfe9f3')
const RAIN_FOG = new THREE.Color('#9aa5b1')
const WARM = new THREE.Color('#ff9a55')
const WHITE = new THREE.Color('#fff4e5')

export function seasonFor(setting, month, lat) {
  if (setting && setting !== 'auto') return setting
  if (Math.abs(lat) < 23.5) return 'summer'
  const north = lat >= 0
  const m = north ? month : ((month + 5) % 12) + 1
  if (m >= 3 && m <= 5) return 'spring'
  if (m >= 6 && m <= 8) return 'summer'
  if (m >= 9 && m <= 11) return 'autumn'
  return 'winter'
}

export function SunSystem({ lat, month, northAngle, weather, center, size }) {
  const ctx = useAnim()
  const { scene } = useThree()
  const light = useRef()
  const hemi = useRef()
  const amb = useRef()
  const sky = useRef()
  const target = useMemo(() => new THREE.Object3D(), [])
  const tmp = useMemo(() => new THREE.Color(), [])
  const R = Math.max(size, 20) * 2.2
  const overcast = weather === 'rain' || weather === 'cloudy' || weather === 'snow'

  useEffect(() => {
    scene.fog = new THREE.Fog(DAY_FOG.clone(), R * 2.5, R * 9)
    return () => { scene.fog = null }
  }, [scene, R])

  useFrame(() => {
    const d = sunDirection(lat, month, ctx.hour.current, northAngle)
    const day = smoothstep(-7, 6, d.elevation)
    ctx.night.current = 1 - day
    const l = light.current
    if (l) {
      l.position.set(center[0] + d.x * R, Math.max(d.y, 0.04) * R, center[2] + d.z * R)
      target.position.set(center[0], 0, center[2])
      l.intensity = (overcast ? 0.55 : 2.8) * smoothstep(-2, 10, d.elevation)
      l.color.copy(WARM).lerp(WHITE, smoothstep(2, 28, d.elevation))
    }
    if (hemi.current) hemi.current.intensity = (overcast ? 0.75 : 0.45) * day + 0.06
    if (amb.current) amb.current.intensity = 0.12 + 0.3 * day
    if (sky.current?.material?.uniforms) {
      sky.current.material.uniforms.sunPosition.value.set(d.x, d.y, d.z)
      sky.current.material.uniforms.turbidity.value = overcast ? 18 : 6
      sky.current.material.uniforms.rayleigh.value = overcast ? 0.6 : 1.8 - day * 0.8
      sky.current.visible = day > 0.02
    }
    tmp.copy(NIGHT).lerp(overcast ? RAIN_FOG : DAY_FOG, day)
    if (scene.fog) scene.fog.color.copy(tmp)
    scene.background = day < 0.02 ? NIGHT : null
    scene.environmentIntensity = 0.12 + 0.75 * day * (overcast ? 0.7 : 1)
  })

  return (
    <>
      <Sky ref={sky} distance={4500} sunPosition={[1, 1, 0]} mieCoefficient={0.005} mieDirectionalG={0.8} />
      <ambientLight ref={amb} intensity={0.3} />
      <hemisphereLight ref={hemi} args={['#dcecff', '#6b7b4a', 0.45]} />
      <primitive object={target} />
      <directionalLight
        ref={light}
        target={target}
        castShadow
        shadow-mapSize={[4096, 4096]}
        shadow-bias={-0.0003}
        shadow-normalBias={0.03}
        shadow-camera-left={-size * 1.2}
        shadow-camera-right={size * 1.2}
        shadow-camera-top={size * 1.2}
        shadow-camera-bottom={-size * 1.2}
        shadow-camera-far={R * 4}
      />
    </>
  )
}

// Rain or snow particles around the site.
export function Weather({ kind, center, size }) {
  const mesh = useRef()
  const count = kind === 'snow' ? 2500 : 4000
  const area = Math.max(size, 20) * 1.6
  const top = 30
  const data = useMemo(() => {
    const arr = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) {
      arr[i * 4] = center[0] + (Math.random() - 0.5) * area
      arr[i * 4 + 1] = Math.random() * top
      arr[i * 4 + 2] = center[2] + (Math.random() - 0.5) * area
      arr[i * 4 + 3] = 0.6 + Math.random() * 0.8
    }
    return arr
  }, [count, area, center])
  const m = useMemo(() => new THREE.Matrix4(), [])
  const q = useMemo(() => new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, 0, 0.08)), [])
  const one = useMemo(() => new THREE.Vector3(1, 1, 1), [])
  const pos = useMemo(() => new THREE.Vector3(), [])

  useFrame(({ clock }, dt) => {
    if (!mesh.current) return
    const t = clock.elapsedTime
    for (let i = 0; i < count; i++) {
      const k = i * 4
      data[k + 1] -= dt * (kind === 'snow' ? 1.2 : 16) * data[k + 3]
      if (data[k + 1] < 0) data[k + 1] += top
      pos.set(
        data[k] + (kind === 'snow' ? Math.sin(t * 0.7 + i) * 0.4 : 0),
        data[k + 1],
        data[k + 2],
      )
      m.compose(pos, q, one)
      mesh.current.setMatrixAt(i, m)
    }
    mesh.current.instanceMatrix.needsUpdate = true
  })

  return (
    <instancedMesh ref={mesh} args={[null, null, count]} frustumCulled={false} userData={{ noExport: true }}>
      {kind === 'snow' ? <sphereGeometry args={[0.04, 5, 4]} /> : <boxGeometry args={[0.012, 0.45, 0.012]} />}
      <meshBasicMaterial color={kind === 'snow' ? '#ffffff' : '#a9c4dd'} transparent opacity={kind === 'snow' ? 0.9 : 0.45} />
    </instancedMesh>
  )
}

// Walkthrough path: room centres joined through doors, at eye height.
function walkPath(elements, H) {
  const rooms = elements.filter((e) => e.type === 'room' && levelOf(e) === 0)
  if (!rooms.length) return null
  const centre = (r) => [num(r.x) + num(r.w) / 2, num(r.y) + num(r.h) / 2]
  const doors = elements.filter((e) => e.type === 'door' && levelOf(e) === 0).map((d) => {
    const [[x1, y1], [x2, y2]] = openingEnds(d)
    return [(x1 + x2) / 2, (y1 + y2) / 2]
  })
  // order rooms: start at the one nearest a door on the outside, then nearest-neighbour
  const left = [...rooms]
  const ordered = [left.splice(0, 1)[0]]
  while (left.length) {
    const [cx, cy] = centre(ordered[ordered.length - 1])
    let bi = 0, bd = Infinity
    left.forEach((r, i) => { const [x, y] = centre(r); const d = Math.hypot(x - cx, y - cy); if (d < bd) { bd = d; bi = i } })
    ordered.push(left.splice(bi, 1)[0])
  }
  const pts = []
  ordered.forEach((r, i) => {
    const [x, y] = centre(r)
    if (i > 0) {
      const [px, py] = centre(ordered[i - 1])
      // nearest door to the midpoint between the two rooms
      const mx = (x + px) / 2, my = (y + py) / 2
      let best = null, bd = 2.5
      for (const d of doors) { const dd = Math.hypot(d[0] - mx, d[1] - my); if (dd < bd) { bd = dd; best = d } }
      if (best) pts.push(new THREE.Vector3(best[0], 1.6, best[1]))
    }
    pts.push(new THREE.Vector3(x, 1.6, y))
  })
  if (pts.length < 2) pts.push(pts[0].clone().add(new THREE.Vector3(1, 0, 1)))
  return new THREE.CatmullRomCurve3(pts, false, 'centripetal')
}

export function CameraRig({ preset, nonce, bounds: b, elements, H, onTourEnd }) {
  const { camera, controls, gl } = useThree()
  const mode = useRef(null)
  const startT = useRef(0)
  const curve = useMemo(() => (preset === 'walkthrough' ? walkPath(elements, H) : null), [preset, nonce]) // eslint-disable-line react-hooks/exhaustive-deps
  const cx = b.x + b.w / 2, cz = b.y + b.h / 2
  const D = Math.max(b.w, b.h, 10)

  useEffect(() => {
    if (!controls) return
    const pos = {
      iso: [cx + D * 0.9, D * 0.75, cz + D * 1.05],
      top: [cx, D * 1.5, cz + 0.01],
      front: [cx, D * 0.3, cz + D * 1.25],
      back: [cx, D * 0.3, cz - D * 1.25],
      left: [cx - D * 1.25, D * 0.3, cz],
      right: [cx + D * 1.25, D * 0.3, cz],
      walk: [cx, 1.6, b.y + b.h + 2],
    }[preset]
    mode.current = preset === 'tour' || preset === 'walkthrough' ? preset : null
    startT.current = performance.now() / 1000
    controls.enabled = !mode.current
    if (pos) {
      camera.position.set(...pos)
      controls.target.set(cx, preset === 'walk' ? 1.5 : 0, cz)
      controls.update()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, nonce, controls])

  useEffect(() => {
    const stop = () => {
      if (mode.current && controls) {
        mode.current = null
        controls.enabled = true
        controls.target.set(cx, 0, cz)
        onTourEnd?.()
      }
    }
    gl.domElement.addEventListener('pointerdown', stop)
    gl.domElement.addEventListener('wheel', stop)
    return () => { gl.domElement.removeEventListener('pointerdown', stop); gl.domElement.removeEventListener('wheel', stop) }
  }, [gl, controls, cx, cz, onTourEnd])

  useFrame(() => {
    if (!mode.current) return
    const t = performance.now() / 1000 - startT.current
    if (mode.current === 'tour') {
      const a = t * 0.16 + Math.PI / 4
      const r = D * (1.05 + 0.25 * Math.sin(t * 0.21))
      camera.position.set(cx + Math.cos(a) * r, D * (0.35 + 0.25 * (0.5 + 0.5 * Math.sin(t * 0.13))), cz + Math.sin(a) * r)
      camera.lookAt(cx, 1.2, cz)
    } else if (curve) {
      const dur = Math.max(8, curve.getLength() / 1.1)
      const u = Math.min((t / dur), 1)
      const p = curve.getPointAt(u)
      const ahead = curve.getPointAt(Math.min(u + 0.03, 1))
      camera.position.copy(p)
      if (u < 0.999) camera.lookAt(ahead.x, 1.5, ahead.z)
      if (u >= 1) { mode.current = null; controls.enabled = true; controls.target.set(p.x + 0.01, 1.5, p.z); onTourEnd?.() }
    }
  })

  return <OrbitControls makeDefault maxPolarAngle={Math.PI / 2 - 0.02} enableDamping dampingFactor={0.08} minDistance={0.5} />
}
