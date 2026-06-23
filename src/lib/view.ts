import type { Point } from '../types'
import { normalize } from './geometry'

/** Viewport transform: screenX = worldX * scale + panX; screenY = -worldY * scale + panY. */
export interface View {
  panX: number
  panY: number
  scale: number // pixels per meter
}

export const worldToScreen = (v: View, p: Point): Point => ({
  x: p.x * v.scale + v.panX,
  y: -p.y * v.scale + v.panY,
})

export const screenToWorld = (v: View, sx: number, sy: number): Point => ({
  x: (sx - v.panX) / v.scale,
  y: -(sy - v.panY) / v.scale,
})

/** Convert a world-space direction to a (normalized) screen-space direction. */
export const screenDir = (worldDir: Point): Point =>
  normalize({ x: worldDir.x, y: -worldDir.y })
