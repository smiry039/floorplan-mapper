import type { Opening, OpeningType, Point, Room } from '../types'
import { add, distance, dot, normalize, perp, pointInPolygon, scale, sub } from './geometry'

// A floor plan stores rooms as independent polygons, but physically two
// adjacent rooms share ONE wall. This module derives that shared-wall view:
// every room edge lying on the same line is merged into wall segments, and
// each segment carries the openings (doors/windows) from *all* rooms on it.
// The scene renders from this model, so a door punched into a shared wall
// clears the wall for both rooms and is drawn exactly once.

/** A door/window resolved to absolute world geometry, drawn once. */
export interface OpeningRender {
  id: string
  roomId: string
  type: OpeningType
  jambA: Point
  jambB: Point
  /** Unit normal pointing into the owner room (used for door swing / glazing). */
  interiorNormal: Point
  hingeAtA: boolean
  swingInterior: boolean
  width: number
  // Owner edge info, for the anchor-dimension chain.
  edgeA: Point
  edgeB: Point
  offset: number
}

/** A stretch of physical wall covered by one or more rooms. */
export interface WallSegment {
  a: Point
  b: Point
  length: number
  roomIds: string[]
  shared: boolean
  /** Gap intervals (meters from `a`) where openings cut through. */
  gaps: Array<[number, number]>
  /** Outward normal for label placement; null for shared walls (centered). */
  exteriorNormal: Point | null
}

export interface WallModel {
  segments: WallSegment[]
  openings: OpeningRender[]
}

const LINE_TOL = 0.05 // meters: edges within this of the same line are merged
const EPS = 1e-4

/** Solid spans (meters along a wall) once gap intervals are subtracted. */
export function solidSpans(
  length: number,
  gaps: Array<[number, number]>,
): Array<[number, number]> {
  const clamped = gaps
    .map(
      ([s, e]) =>
        [Math.max(0, Math.min(length, s)), Math.max(0, Math.min(length, e))] as [number, number],
    )
    .filter(([s, e]) => e - s > EPS)
    .sort((a, b) => a[0] - b[0])
  const spans: Array<[number, number]> = []
  let pos = 0
  for (const [s, e] of clamped) {
    if (s > pos) spans.push([pos, s])
    pos = Math.max(pos, e)
  }
  if (pos < length) spans.push([pos, length])
  return spans
}

interface Edge {
  roomId: string
  room: Room
  a: Point
  b: Point
  openings: Opening[]
}

export function buildWallModel(rooms: Room[]): WallModel {
  // 1. Collect every room edge.
  const edges: Edge[] = []
  for (const room of rooms) {
    const n = room.vertices.length
    for (let i = 0; i < n; i++) {
      const a = room.vertices[i]
      const b = room.vertices[(i + 1) % n]
      if (distance(a, b) < 1e-6) continue
      edges.push({ roomId: room.id, room, a, b, openings: room.openings.filter((o) => o.wallIndex === i) })
    }
  }

  // 2. Group edges that lie on the same infinite line (within tolerance).
  const groups = new Map<string, Edge[]>()
  const quant = (v: number, step: number) => Math.round(v / step)
  for (const e of edges) {
    const u = normalize(sub(e.b, e.a))
    let nx = -u.y
    let ny = u.x
    let c = nx * e.a.x + ny * e.a.y
    // Canonicalize the normal so opposite-facing edges share a key.
    if (nx < -1e-6 || (Math.abs(nx) < 1e-6 && ny < 0)) {
      nx = -nx
      ny = -ny
      c = -c
    }
    const key = `${quant(nx, 0.01)}:${quant(ny, 0.01)}:${quant(c, LINE_TOL)}`
    const arr = groups.get(key)
    if (arr) arr.push(e)
    else groups.set(key, [e])
  }

  const segments: WallSegment[] = []
  const openings: OpeningRender[] = []

  // 3. Resolve each colinear group into wall segments via a 1-D interval overlay.
  for (const group of groups.values()) {
    const P0 = group[0].a
    const U = normalize(sub(group[0].b, group[0].a))
    const proj = (p: Point) => dot(sub(p, P0), U)

    const intervals = group.map((e) => {
      const ta = proj(e.a)
      const tb = proj(e.b)
      return { e, lo: Math.min(ta, tb), hi: Math.max(ta, tb) }
    })

    // Build opening renders + their projected spans along this group's axis.
    const groupOpenings: Array<{ lo: number; hi: number }> = []
    for (const e of group) {
      const eu = normalize(sub(e.b, e.a))
      const eMid = add(e.a, scale(eu, distance(e.a, e.b) / 2))
      let interiorN = perp(eu)
      if (!pointInPolygon(add(eMid, scale(interiorN, 0.02)), e.room.vertices)) {
        interiorN = scale(interiorN, -1)
      }
      for (const o of e.openings) {
        const jambA = add(e.a, scale(eu, o.offset))
        const jambB = add(e.a, scale(eu, o.offset + o.width))
        openings.push({
          id: o.id,
          roomId: e.roomId,
          type: o.type,
          jambA,
          jambB,
          interiorNormal: interiorN,
          hingeAtA: o.hinge === 'start',
          swingInterior: o.swing === 'in',
          width: o.width,
          edgeA: e.a,
          edgeB: e.b,
          offset: o.offset,
        })
        const pa = proj(jambA)
        const pb = proj(jambB)
        groupOpenings.push({ lo: Math.min(pa, pb), hi: Math.max(pa, pb) })
      }
    }

    // Subdivide at every edge endpoint, then keep covered intervals.
    const breakpoints = Array.from(new Set(intervals.flatMap((iv) => [iv.lo, iv.hi]))).sort(
      (a, b) => a - b,
    )
    for (let k = 0; k < breakpoints.length - 1; k++) {
      const t0 = breakpoints[k]
      const t1 = breakpoints[k + 1]
      if (t1 - t0 < EPS) continue
      const mid = (t0 + t1) / 2
      const covering = intervals.filter((iv) => iv.lo <= mid && iv.hi >= mid)
      if (covering.length === 0) continue

      const roomIds = Array.from(new Set(covering.map((iv) => iv.e.roomId)))
      const shared = roomIds.length >= 2
      const a = add(P0, scale(U, t0))
      const b = add(P0, scale(U, t1))

      const gaps: Array<[number, number]> = []
      for (const go of groupOpenings) {
        const s = Math.max(go.lo, t0)
        const e = Math.min(go.hi, t1)
        if (e - s > EPS) gaps.push([s - t0, e - t0])
      }

      let exteriorNormal: Point | null = null
      if (!shared) {
        let n = perp(U)
        const segMid = add(P0, scale(U, mid))
        // If midpoint + n is inside the room, n points inward -> flip to outward.
        if (pointInPolygon(add(segMid, scale(n, 0.02)), covering[0].e.room.vertices)) {
          n = scale(n, -1)
        }
        exteriorNormal = n
      }

      segments.push({ a, b, length: t1 - t0, roomIds, shared, gaps, exteriorNormal })
    }
  }

  return { segments, openings }
}
