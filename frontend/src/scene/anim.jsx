import { createContext, useContext, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BUILD_STAGES } from '../lib/drawing'

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3)
export const easeOutBack = (t) => {
  const c1 = 1.70158, c3 = c1 + 1
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)
}
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

// Shared animation state (refs, mutated every frame; no React re-renders).
export const AnimCtx = createContext(null)
export const useAnim = () => useContext(AnimCtx)

/**
 * Wraps an element so it can
 *  - grow in during the construction animation (stage = construction order),
 *  - pop in when it is newly added (e.g. by the chat),
 *  - lift apart in the exploded-floors view.
 * mode "y" grows upward from pivot; mode "pop" scales uniformly around pivot.
 */
export function Anim({ stage = 8, level = 0, pivot = [0, 0, 0], mode = 'y', children }) {
  const ctx = useAnim()
  const outer = useRef()
  const inner = useRef()
  const born = useRef(null)

  useFrame(({ clock }) => {
    const g = inner.current
    if (!g || !ctx) return
    const t = clock.elapsedTime
    if (born.current === null) born.current = t
    let pop = 1
    const settled = ctx.settledAt.current
    if (settled !== null && born.current > settled) pop = easeOutBack(clamp((t - born.current) / 0.55))
    const stages = BUILD_STAGES.length
    const s = easeOutCubic(clamp(ctx.build.current * stages - stage))
    const v = Math.max(0.0001, s * pop)
    if (mode === 'y') g.scale.set(1, v, 1)
    else g.scale.set(v, v, v)
    g.visible = v > 0.002
    outer.current.position.y = level * ctx.explode.current * 4
  })

  return (
    <group ref={outer}>
      <group position={pivot}>
        <group ref={inner}>
          <group position={[-pivot[0], -pivot[1], -pivot[2]]}>{children}</group>
        </group>
      </group>
    </group>
  )
}
