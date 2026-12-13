import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Environment, Lightformer } from '@react-three/drei'
import { Bloom, EffectComposer, N8AO, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { BUILD_STAGES, DEFAULT_SETTINGS, drawingBounds, levelOf, num } from '../lib/drawing'
import { daylightHours } from '../lib/sun'
import { texture } from '../lib/textures'
import { AnimCtx, useAnim } from '../scene/anim'
import { CameraRig, SunSystem, Weather, seasonFor } from '../scene/environment'
import { Model } from '../scene/models'

/**
 * Realistic 3D view + simulations.
 * sim = { hour, sunPlaying, buildPlaying, buildNonce, explode, quality, xray }
 */
const Scene3D = forwardRef(function Scene3D(
  { drawing, selected, onSelect, camera, cameraNonce, showLabels, maxLevel, sim, lat = 20, onHour, onBuild, onTourEnd },
  ref,
) {
  const modelRef = useRef()
  const glRef = useRef()
  const s = { ...DEFAULT_SETTINGS, ...drawing.settings }
  const anim = useMemo(() => ({
    build: { current: 1 },
    explode: { current: 0 },
    hour: { current: num(s.time_of_day, 14) },
    night: { current: 0 },
    wind: { current: 1 },
    settledAt: { current: null },
  }), []) // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(ref, () => ({
    async exportGLB() {
      const exporter = new GLTFExporter()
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
    // Record the canvas (e.g. during a tour / build animation) to a WebM video.
    record(seconds = 12) {
      const canvas = glRef.current?.domElement
      if (!canvas?.captureStream || typeof MediaRecorder === 'undefined') return Promise.reject(new Error('Video recording is not supported in this browser'))
      const stream = canvas.captureStream(30)
      const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m))
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 })
      const chunks = []
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
      return new Promise((resolve) => {
        rec.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }))
        rec.start(250)
        setTimeout(() => rec.stop(), seconds * 1000)
      })
    },
  }))

  const shown = useMemo(() => drawing.elements.filter((e) => !e.hidden), [drawing.elements])
  const elements = useMemo(
    () => shown.filter((e) => maxLevel === undefined || levelOf(e) <= maxLevel),
    [shown, maxLevel],
  )
  const b = useMemo(() => drawingBounds(drawing.elements), [drawing.elements])
  const center = useMemo(() => [b.x + b.w / 2, 0, b.y + b.h / 2], [b])
  const size = Math.max(b.w, b.h, 12)
  const month = num(s.month, 6)
  const season = seasonFor(s.season, month, lat)
  const weather = s.weather || 'clear'
  const high = sim.quality !== 'fast'
  const xray = !!s.show_structure || sim.xray

  // keep the clock hour in sync with the setting when not playing
  useEffect(() => { if (!sim.sunPlaying) anim.hour.current = num(s.time_of_day, 14) }, [s.time_of_day, sim.sunPlaying, anim])
  useEffect(() => { anim.wind.current = weather === 'rain' ? 2.6 : weather === 'snow' ? 1.6 : 1 }, [weather, anim])
  useEffect(() => { if (sim.buildPlaying) anim.build.current = 0 }, [sim.buildNonce, sim.buildPlaying, anim])

  const groundMap = useMemo(() => texture('grass', { color: s.ground_color, w: 240, h: 240, scale: 3 }), [s.ground_color])

  return (
    <AnimCtx.Provider value={anim}>
      <Canvas
        shadows
        dpr={[1, high ? 2 : 1.25]}
        camera={{ position: [b.x + b.w * 1.4, size * 0.9, b.y + b.h * 1.6], fov: 45, near: 0.1, far: 5000 }}
        gl={{ preserveDrawingBuffer: true, antialias: !high, toneMapping: THREE.ACESFilmicToneMapping }}
        onCreated={({ gl }) => { glRef.current = gl }}
        onPointerMissed={(e) => e.button === 0 && onSelect(null)}
      >
        <Driver sim={sim} lat={lat} month={month} onHour={onHour} onBuild={onBuild} />
        <SunSystem lat={lat} month={month} northAngle={num(s.north_angle)} weather={weather} center={center} size={size} />
        <Environment resolution={128} frames={1}>
          <Lightformer form="rect" intensity={2.2} color="#dbeaff" scale={[40, 40]} position={[0, 20, 0]} rotation-x={Math.PI / 2} />
          <Lightformer form="rect" intensity={1.2} color="#fff1dc" scale={[30, 8]} position={[0, 4, -20]} />
          <Lightformer form="rect" intensity={0.8} color="#ffffff" scale={[30, 8]} position={[20, 4, 0]} rotation-y={-Math.PI / 2} />
          <Lightformer form="ring" intensity={0.6} color="#c9e2ff" scale={10} position={[-20, 6, 10]} rotation-y={Math.PI / 2} />
        </Environment>
        <CameraRig preset={camera} nonce={cameraNonce} bounds={b} elements={elements} H={num(s.wall_height, 3)} onTourEnd={onTourEnd} />

        <mesh rotation-x={-Math.PI / 2} position={[center[0], -0.01, center[2]]} receiveShadow userData={{ noExport: true }}>
          <planeGeometry args={[240, 240]} />
          <meshStandardMaterial
            map={groundMap}
            color={weather === 'snow' ? '#f4f7fb' : '#ffffff'}
            roughness={weather === 'rain' ? 0.35 : 0.95}
            transparent={!!s.show_structure}
            opacity={s.show_structure ? 0.45 : 1}
            depthWrite={!s.show_structure}
          />
        </mesh>

        <group ref={modelRef} name={drawing.name}>
          <Model elements={elements} all={shown} s={s} selected={selected} onSelect={onSelect}
            showLabels={showLabels} season={season} xray={xray} />
        </group>

        {(weather === 'rain' || weather === 'snow') && <Weather kind={weather} center={center} size={size} />}

        {high && (
          <EffectComposer multisampling={0} enableNormalPass={false}>
            <N8AO aoRadius={1.1} intensity={2.2} distanceFalloff={0.6} quality="medium" halfRes />
            <Bloom luminanceThreshold={0.85} luminanceSmoothing={0.2} intensity={0.55} mipmapBlur />
            <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
            <SMAA />
            <Vignette offset={0.25} darkness={0.45} />
          </EffectComposer>
        )}
      </Canvas>
    </AnimCtx.Provider>
  )
})

export default Scene3D

// Advances simulations every frame and reports progress to the UI (throttled).
function Driver({ sim, lat, month, onHour, onBuild }) {
  const ctx = useMemo(() => ({ lastReport: 0 }), [])
  const anim = useAnim()
  const { sunrise, sunset } = useMemo(() => daylightHours(lat, month), [lat, month])
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime
    if (anim.settledAt.current === null && t > 1.2) anim.settledAt.current = t
    // sun-path simulation: sweep from before sunrise to after sunset
    if (sim.sunPlaying) {
      anim.hour.current += dt * 1.4
      if (anim.hour.current > sunset + 1.2) anim.hour.current = sunrise - 1
    }
    // construction animation
    if (sim.buildPlaying && anim.build.current < 1) {
      anim.build.current = Math.min(1, anim.build.current + dt / (BUILD_STAGES.length * 1.6))
    }
    // exploded floors
    anim.explode.current += ((sim.explode ? 1 : 0) - anim.explode.current) * Math.min(1, dt * 3)
    if (t - ctx.lastReport > 0.12) {
      ctx.lastReport = t
      if (sim.sunPlaying) onHour?.(anim.hour.current)
      if (sim.buildPlaying) onBuild?.(anim.build.current)
    }
  })
  return null
}

