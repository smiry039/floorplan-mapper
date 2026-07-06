import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { usePlan, DEFAULT_OPENING_WIDTH } from '../store/planStore'
import type { FloorPlan, OpeningType, Point } from '../types'
import {
  add,
  bearingToVector,
  closestPointOnSegment,
  distance,
  normalize,
  pointInPolygon,
  scale as vscale,
  snapPoint,
  sub,
} from '../lib/geometry'
import { allIntersections, guideGeom } from '../lib/guides'
import { formatLength } from '../lib/units'
import { screenToWorld, worldToScreen, type View } from '../lib/view'
import { PlanScene } from './PlanScene'

const SNAP_M = 0.05 // 5 cm placement/edit grid
const HIT_PX = 14
const TAP_MOVE_TOL = 8 // px a tap may drift before it becomes a pan

type DragState =
  | { kind: 'pan'; lastX: number; lastY: number }
  | { kind: 'room'; roomId: string; lastWorld: Point }
  | { kind: 'vertex'; roomId: string; index: number }
  // A pending tap with a placement tool: places on pointer-up unless it drifts
  // into a pan or a second finger starts a pinch.
  | { kind: 'placeTap'; startX: number; startY: number }

interface PinchState {
  startDist: number
  startCx: number
  startCy: number
  startView: View
}

/** Choose a grid step (meters) that renders at a comfortable on-screen spacing. */
function niceStep(scale: number): number {
  const steps = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50, 100]
  for (const s of steps) if (s * scale >= 26) return s
  return 200
}

function nearestWall(world: Point, plan: FloorPlan, view: View, pxThreshold: number) {
  let best: { roomId: string; wallIndex: number; t: number; a: Point; b: Point } | null = null
  let bestPx = Infinity
  for (const r of plan.rooms) {
    for (let i = 0; i < r.vertices.length; i++) {
      const a = r.vertices[i]
      const b = r.vertices[(i + 1) % r.vertices.length]
      const cp = closestPointOnSegment(world, a, b)
      const px = cp.dist * view.scale
      if (px < bestPx) {
        bestPx = px
        best = { roomId: r.id, wallIndex: i, t: cp.t, a, b }
      }
    }
  }
  return best && bestPx <= pxThreshold ? best : null
}

function nearestOpening(world: Point, plan: FloorPlan, view: View, pxThreshold: number) {
  let best: { roomId: string; openingId: string } | null = null
  let bestPx = Infinity
  for (const r of plan.rooms) {
    for (const o of r.openings) {
      const a = r.vertices[o.wallIndex]
      const b = r.vertices[(o.wallIndex + 1) % r.vertices.length]
      if (!a || !b) continue
      const u = normalize(sub(b, a))
      const center = add(a, vscale(u, o.offset + o.width / 2))
      const px = distance(world, center) * view.scale
      if (px < bestPx) {
        bestPx = px
        best = { roomId: r.id, openingId: o.id }
      }
    }
  }
  return best && bestPx <= pxThreshold ? best : null
}

interface SnapResult {
  point: Point
  kind: 'corner' | 'opening' | 'origin' | 'guide'
}

/**
 * Find the nearest "feature" to snap a placed point to: an existing room
 * corner, a door/window jamb or centre, the origin, or (when supplied) a
 * guide intersection / measurement mark. Guide intersections get a slight
 * priority so tracing over a dense web of guides feels certain.
 */
function findSnap(
  world: Point,
  plan: FloorPlan,
  view: View,
  pxThreshold: number,
  guidePts?: Point[],
): SnapResult | null {
  let best: SnapResult | null = null
  let bestPx = Infinity
  const consider = (point: Point, kind: SnapResult['kind'], bias = 1) => {
    const px = distance(world, point) * view.scale * bias
    if (px < bestPx) {
      bestPx = px
      best = { point, kind }
    }
  }
  consider({ x: 0, y: 0 }, 'origin')
  if (guidePts) for (const p of guidePts) consider(p, 'guide', 0.75)
  for (const r of plan.rooms) {
    for (const v of r.vertices) consider(v, 'corner')
    for (const o of r.openings) {
      const a = r.vertices[o.wallIndex]
      const b = r.vertices[(o.wallIndex + 1) % r.vertices.length]
      if (!a || !b) continue
      const u = normalize(sub(b, a))
      consider(add(a, vscale(u, o.offset)), 'opening')
      consider(add(a, vscale(u, o.offset + o.width)), 'opening')
      consider(add(a, vscale(u, o.offset + o.width / 2)), 'opening')
    }
  }
  return best && bestPx <= pxThreshold ? best : null
}

const SNAP_KIND_LABEL: Record<SnapResult['kind'], string> = {
  corner: 'corner',
  opening: 'opening',
  origin: 'origin',
  guide: 'guide ✕',
}

const TOOL_HINTS: Record<string, string> = {
  select: 'Click a room to select it. Drag to move, drag a corner to reshape. Delete key removes it.',
  rect: 'Set width & length in the panel, then click on the canvas to drop the room.',
  door: 'Click on a wall to add a door. Fine-tune position & swing in the panel.',
  window: 'Click on a wall to add a window. Fine-tune position & width in the panel.',
  hollow: 'Click on a wall to add a hollow opening (a plain gap). Set its width & position in the panel.',
  measure: 'Tap where the tape is hooked (anchor), then enter distances — each one squares off guides.',
  trace: 'Tap guide intersections to trace the room. Tap the start point to close it.',
}

export function Canvas({
  svgRef,
  variant = 'desktop',
}: {
  svgRef: RefObject<SVGSVGElement>
  variant?: 'desktop' | 'mobile'
}) {
  const mobile = variant === 'mobile'
  const containerRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 1000, h: 700 })
  const [view, setView] = useState<View | null>(null)
  const [cursor, setCursor] = useState<Point | null>(null)
  const [snap, setSnap] = useState<SnapResult | null>(null)
  const drag = useRef<DragState | null>(null)
  const spaceHeld = useRef(false)
  // Active touch/mouse pointers (for pinch-zoom + two-finger pan).
  const pointers = useRef<Map<number, { x: number; y: number }>>(new Map())
  const pinch = useRef<PinchState | null>(null)

  const plan = usePlan((s) => s.plan)
  const tool = usePlan((s) => s.tool)
  const draft = usePlan((s) => s.draft)
  const pending = usePlan((s) => s.pending)
  const selection = usePlan((s) => s.selection)
  const measure = usePlan((s) => s.measure)

  // Guide intersections + marks are the primary snap targets when measuring
  // and tracing.
  const guidePts = useMemo(() => {
    const pts = allIntersections(plan.guides)
    for (const m of plan.marks) pts.push(m.at)
    return pts
  }, [plan.guides, plan.marks])

  // --- Sizing --------------------------------------------------------------
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const measure = () => {
      const r = el.getBoundingClientRect()
      setSize({ w: Math.max(1, r.width), h: Math.max(1, r.height) })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Initialize the view once we know our size: origin centered, 45 px / meter.
  useEffect(() => {
    setView((v) => v ?? { panX: size.w / 2, panY: size.h / 2, scale: 45 })
  }, [size])

  // --- Wheel zoom (native listener so we can preventDefault) ---------------
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const sx = e.clientX - rect.left
      const sy = e.clientY - rect.top
      setView((v) => {
        if (!v) return v
        const factor = Math.exp(-e.deltaY * 0.0015)
        const scale = Math.min(400, Math.max(4, v.scale * factor))
        const wx = (sx - v.panX) / v.scale
        const wy = -(sy - v.panY) / v.scale
        return { scale, panX: sx - wx * scale, panY: sy + wy * scale }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // --- Space-to-pan --------------------------------------------------------
  useEffect(() => {
    const isTyping = () => {
      const el = document.activeElement
      return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')
    }
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isTyping()) spaceHeld.current = true
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceHeld.current = false
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  if (!view) {
    return <div ref={containerRef} className="canvas" />
  }

  const localPoint = (e: { clientX: number; clientY: number }) => {
    const rect = containerRef.current!.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }
  const toS = (p: Point) => worldToScreen(view, p)

  // --- Pointer interaction -------------------------------------------------
  // Placement tools (rect / walls / door / window / hollow) act on a TAP
  // (pointer-up without drift), so a finger-drag pans and a pinch zooms without
  // dropping anything. This runs for both touch and mouse.
  const placeAt = (world: Point, sx: number, sy: number, touch: boolean) => {
    const st = usePlan.getState()
    const wsnap = snapPoint(world, SNAP_M)

    if (st.tool === 'rect') {
      const { width, height } = st.rectSize
      st.addRectRoom({ x: wsnap.x - width / 2, y: wsnap.y - height / 2 }, width, height)
      return
    }

    if (st.tool === 'measure') {
      // Hook the tape: snap the anchor to guides/corners/origin when close.
      const snapHit = findSnap(world, st.plan, view, touch ? HIT_PX * 2 : HIT_PX, guidePts)
      st.setMeasureAnchor(snapHit ? snapHit.point : wsnap)
      return
    }

    if (st.tool === 'walls' || st.tool === 'trace') {
      const tracing = st.tool === 'trace'
      const snapHit = findSnap(
        world,
        st.plan,
        view,
        touch ? HIT_PX * 2 : HIT_PX * (tracing ? 1.4 : 1),
        tracing ? guidePts : undefined,
      )
      const place = snapHit ? snapHit.point : wsnap
      if (!st.draft) {
        st.startDraft(place)
        return
      }
      const startS = toS(st.draft.vertices[0])
      const closeR = touch ? HIT_PX * 1.8 : HIT_PX
      if (st.draft.vertices.length >= 3 && Math.hypot(startS.x - sx, startS.y - sy) < closeR) {
        st.closeDraft()
        return
      }
      st.addDraftVertex(place)
      return
    }

    if (st.tool === 'door' || st.tool === 'window' || st.tool === 'hollow') {
      const type: OpeningType = st.tool
      const hit = nearestWall(world, st.plan, view, touch ? HIT_PX * 2 : HIT_PX + 4)
      if (hit) {
        const wallLen = distance(hit.a, hit.b)
        const defW = Math.min(DEFAULT_OPENING_WIDTH[type], wallLen)
        let offset = hit.t * wallLen - defW / 2
        offset = Math.max(0, Math.min(wallLen - defW, offset))
        st.addOpening(hit.roomId, hit.wallIndex, offset, defW, type)
      }
      return
    }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    const { x: sx, y: sy } = localPoint(e)
    pointers.current.set(e.pointerId, { x: sx, y: sy })
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)

    // Second finger down -> start a pinch (zoom + pan), abandoning any tap/drag.
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinch.current = {
        startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        startCx: (a.x + b.x) / 2,
        startCy: (a.y + b.y) / 2,
        startView: view,
      }
      drag.current = null
      return
    }
    if (pointers.current.size > 2) return

    if (e.button === 1 || e.button === 2 || spaceHeld.current) {
      drag.current = { kind: 'pan', lastX: sx, lastY: sy }
      return
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return

    const touch = e.pointerType !== 'mouse'
    const st = usePlan.getState()

    if (st.tool !== 'select') {
      // Tap to place, drag to pan (resolved on move / up).
      drag.current = { kind: 'placeTap', startX: sx, startY: sy }
      return
    }

    // Select tool: hit-test with finger-friendly tolerances on touch.
    const world = screenToWorld(view, sx, sy)
    const vTol = touch ? 16 : 9
    const oTol = touch ? 22 : 14
    if (st.selection.roomId) {
      const r = st.plan.rooms.find((r) => r.id === st.selection.roomId)
      if (r) {
        for (let i = 0; i < r.vertices.length; i++) {
          const vs = toS(r.vertices[i])
          if (Math.hypot(vs.x - sx, vs.y - sy) < vTol) {
            st.beginHistory()
            drag.current = { kind: 'vertex', roomId: r.id, index: i }
            st.select({ vertexIndex: i, openingId: null })
            return
          }
        }
      }
    }
    const opHit = nearestOpening(world, st.plan, view, oTol)
    if (opHit) {
      st.select({ roomId: opHit.roomId, openingId: opHit.openingId, vertexIndex: null })
      return
    }
    for (let i = st.plan.rooms.length - 1; i >= 0; i--) {
      const r = st.plan.rooms[i]
      if (pointInPolygon(world, r.vertices)) {
        st.select({ roomId: r.id, openingId: null, vertexIndex: null })
        st.beginHistory()
        drag.current = { kind: 'room', roomId: r.id, lastWorld: world }
        return
      }
    }
    st.clearSelection()
    drag.current = { kind: 'pan', lastX: sx, lastY: sy }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const { x: sx, y: sy } = localPoint(e)
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: sx, y: sy })

    // Pinch: zoom around the two-finger midpoint and pan with it.
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1
      const cx = (a.x + b.x) / 2
      const cy = (a.y + b.y) / 2
      const sv = pinch.current.startView
      const scale = Math.min(400, Math.max(4, sv.scale * (dist / pinch.current.startDist)))
      const wx = (pinch.current.startCx - sv.panX) / sv.scale
      const wy = -(pinch.current.startCy - sv.panY) / sv.scale
      setView({ scale, panX: cx - wx * scale, panY: cy + wy * scale })
      return
    }

    const world = screenToWorld(view, sx, sy)
    setCursor(world)
    setSnap(
      tool === 'walls'
        ? findSnap(world, plan, view, HIT_PX)
        : tool === 'trace' || tool === 'measure'
          ? findSnap(world, plan, view, HIT_PX * 1.4, guidePts)
          : null,
    )

    const d = drag.current
    if (!d) return
    if (d.kind === 'placeTap') {
      if (Math.hypot(sx - d.startX, sy - d.startY) > TAP_MOVE_TOL) {
        drag.current = { kind: 'pan', lastX: sx, lastY: sy }
      }
      return
    }
    if (d.kind === 'pan') {
      const dx = sx - d.lastX
      const dy = sy - d.lastY
      d.lastX = sx
      d.lastY = sy
      setView((v) => (v ? { ...v, panX: v.panX + dx, panY: v.panY + dy } : v))
    } else if (d.kind === 'room') {
      const delta = { x: world.x - d.lastWorld.x, y: world.y - d.lastWorld.y }
      d.lastWorld = world
      usePlan.getState().moveRoomLive(d.roomId, delta)
    } else if (d.kind === 'vertex') {
      usePlan.getState().moveVertexLive(d.roomId, d.index, snapPoint(world, SNAP_M))
    }
  }

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current
    const tap = d && d.kind === 'placeTap' ? d : null
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) pinch.current = null
    ;(e.currentTarget as Element).releasePointerCapture?.(e.pointerId)

    // A clean tap with a placement tool: place at the down position.
    if (tap && pointers.current.size === 0) {
      const touch = e.pointerType !== 'mouse'
      placeAt(screenToWorld(view, tap.startX, tap.startY), tap.startX, tap.startY, touch)
    }
    if (pointers.current.size === 0) drag.current = null
  }

  const onPointerCancel = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) pinch.current = null
    if (pointers.current.size === 0) drag.current = null
  }

  // --- Zoom controls -------------------------------------------------------
  const zoomBy = (factor: number) => {
    setView((v) => {
      if (!v) return v
      const scale = Math.min(400, Math.max(4, v.scale * factor))
      const cx = size.w / 2
      const cy = size.h / 2
      const wx = (cx - v.panX) / v.scale
      const wy = -(cy - v.panY) / v.scale
      return { scale, panX: cx - wx * scale, panY: cy + wy * scale }
    })
  }

  const fit = () => {
    const all: Point[] = [{ x: 0, y: 0 }]
    plan.rooms.forEach((r) => r.vertices.forEach((v) => all.push(v)))
    let minX = Math.min(...all.map((p) => p.x))
    let maxX = Math.max(...all.map((p) => p.x))
    let minY = Math.min(...all.map((p) => p.y))
    let maxY = Math.max(...all.map((p) => p.y))
    if (maxX - minX < 1) { minX -= 2; maxX += 2 }
    if (maxY - minY < 1) { minY -= 2; maxY += 2 }
    const pad = 60
    const scale = Math.min(
      400,
      Math.max(4, Math.min((size.w - 2 * pad) / (maxX - minX), (size.h - 2 * pad) / (maxY - minY))),
    )
    const cx = (minX + maxX) / 2
    const cy = (minY + maxY) / 2
    setView({ scale, panX: size.w / 2 - cx * scale, panY: size.h / 2 + cy * scale })
  }

  // --- Grid ----------------------------------------------------------------
  const tl = screenToWorld(view, 0, 0)
  const br = screenToWorld(view, size.w, size.h)
  const step = niceStep(view.scale)
  const gridLines: JSX.Element[] = []
  const ixStart = Math.floor(Math.min(tl.x, br.x) / step)
  const ixEnd = Math.ceil(Math.max(tl.x, br.x) / step)
  for (let ix = ixStart; ix <= ixEnd; ix++) {
    const x = worldToScreen(view, { x: ix * step, y: 0 }).x
    const major = ix % 5 === 0
    gridLines.push(
      <line
        key={`gx-${ix}`}
        x1={x}
        y1={0}
        x2={x}
        y2={size.h}
        className={ix === 0 ? 'axis' : major ? 'grid-major' : 'grid-line'}
      />,
    )
  }
  const iyStart = Math.floor(Math.min(tl.y, br.y) / step)
  const iyEnd = Math.ceil(Math.max(tl.y, br.y) / step)
  for (let iy = iyStart; iy <= iyEnd; iy++) {
    const y = worldToScreen(view, { x: 0, y: iy * step }).y
    const major = iy % 5 === 0
    gridLines.push(
      <line
        key={`gy-${iy}`}
        x1={0}
        y1={y}
        x2={size.w}
        y2={y}
        className={iy === 0 ? 'axis' : major ? 'grid-major' : 'grid-line'}
      />,
    )
  }

  const origin = toS({ x: 0, y: 0 })

  // --- Construction guides --------------------------------------------------
  const guideEls: JSX.Element[] = []
  const worldDiag = Math.hypot(size.w, size.h) / view.scale
  for (const g of plan.guides) {
    let a: Point
    let b: Point
    if (g.axis === 'h') {
      a = { x: tl.x, y: g.c }
      b = { x: br.x, y: g.c }
    } else if (g.axis === 'v') {
      a = { x: g.c, y: tl.y }
      b = { x: g.c, y: br.y }
    } else {
      const G = guideGeom(g)
      // Center the drawn span on the viewport middle so it always crosses it.
      const mid = screenToWorld(view, size.w / 2, size.h / 2)
      const t0 = (mid.x - G.p.x) * G.u.x + (mid.y - G.p.y) * G.u.y
      a = add(G.p, vscale(G.u, t0 - worldDiag))
      b = add(G.p, vscale(G.u, t0 + worldDiag))
    }
    const sa = toS(a)
    const sb = toS(b)
    guideEls.push(
      <line key={g.id} x1={sa.x} y1={sa.y} x2={sb.x} y2={sb.y} className="guide-line" />,
    )
  }
  for (const m of plan.marks) {
    const s = toS(m.at)
    guideEls.push(
      <g key={m.id} className="mark">
        <circle cx={s.x} cy={s.y} r={3} />
        <text x={s.x + 6} y={s.y - 6}>{formatLength(m.dist, plan.unit)}</text>
      </g>,
    )
  }
  // The measuring anchor + direction arrow.
  if (tool === 'measure' && measure.anchor) {
    const s = toS(measure.anchor)
    const dir = bearingToVector(measure.dirDeg, 1)
    const tip = { x: s.x + dir.x * 34, y: s.y - dir.y * 34 }
    guideEls.push(
      <g key="m-anchor" className="measure-anchor">
        <circle cx={s.x} cy={s.y} r={9} className="anchor-ring" />
        <circle cx={s.x} cy={s.y} r={3} className="anchor-dot" />
        <line x1={s.x} y1={s.y} x2={tip.x} y2={tip.y} className="anchor-arrow" markerEnd="url(#arrowhead)" />
      </g>,
    )
  }

  // --- Draft (wall-walking) rendering --------------------------------------
  const draftEls: JSX.Element[] = []
  if (draft && draft.vertices.length > 0) {
    const v = draft.vertices
    const screenPts = v.map(toS)
    if (screenPts.length >= 2) {
      draftEls.push(
        <polyline
          key="draft-line"
          points={screenPts.map((p) => `${p.x},${p.y}`).join(' ')}
          className="draft-path"
        />,
      )
    }
    // Segment length labels.
    for (let i = 0; i < v.length - 1; i++) {
      const midS = toS({ x: (v[i].x + v[i + 1].x) / 2, y: (v[i].y + v[i + 1].y) / 2 })
      draftEls.push(
        <text key={`dl-${i}`} x={midS.x} y={midS.y - 6} className="dim-label" textAnchor="middle">
          {formatLength(distance(v[i], v[i + 1]), plan.unit)}
        </text>,
      )
    }
    // Closing line back to start.
    if (v.length >= 2) {
      const last = screenPts[screenPts.length - 1]
      draftEls.push(
        <line
          key="draft-close"
          x1={last.x}
          y1={last.y}
          x2={screenPts[0].x}
          y2={screenPts[0].y}
          className="draft-close"
        />,
      )
    }
    // Vertices.
    screenPts.forEach((p, i) => {
      draftEls.push(
        <circle
          key={`dv-${i}`}
          cx={p.x}
          cy={p.y}
          r={i === 0 ? 6 : 4}
          className={i === 0 ? 'draft-start' : 'draft-vertex'}
        />,
      )
    })
    // Doors / windows noted during the walk.
    draft.openings.forEach((o) => {
      const a = v[o.wallIndex]
      const b = v[o.wallIndex + 1]
      if (!a || !b) return
      const u = normalize(sub(b, a))
      const ja = toS(add(a, vscale(u, o.offset)))
      const jb = toS(add(a, vscale(u, o.offset + o.width)))
      draftEls.push(
        <line
          key={`do-${o.id}`}
          x1={ja.x}
          y1={ja.y}
          x2={jb.x}
          y2={jb.y}
          className={`draft-opening ${o.type}`}
        />,
      )
    })
    // Preview segment: from pending input, else follow the cursor.
    const lastV = v[v.length - 1]
    let previewEnd: Point | null = null
    if (pending && pending.length > 0) {
      previewEnd = add(lastV, bearingToVector(pending.bearingDeg, pending.length))
    } else if ((tool === 'walls' || tool === 'trace') && cursor) {
      previewEnd = snap ? snap.point : snapPoint(cursor, SNAP_M)
    }
    if (previewEnd) {
      const a = toS(lastV)
      const b = toS(previewEnd)
      draftEls.push(
        <line key="preview" x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="preview-line" />,
      )
      const midS = toS({ x: (lastV.x + previewEnd.x) / 2, y: (lastV.y + previewEnd.y) / 2 })
      draftEls.push(
        <text key="preview-label" x={midS.x} y={midS.y - 6} className="preview-label" textAnchor="middle">
          {formatLength(distance(lastV, previewEnd), plan.unit)}
        </text>,
      )
    }
  }

  const hint =
    tool === 'walls'
      ? draft
        ? 'Click to drop a corner, or use the panel for exact measurements. Click the start dot (or "Close room") to finish.'
        : 'Click on the canvas to set the first corner — or start at the origin from the panel.'
      : TOOL_HINTS[tool]

  const showHandles = tool === 'select'

  return (
    <div className={`canvas ${mobile ? 'mobile' : ''}`} ref={containerRef}>
      <svg
        ref={svgRef}
        width={size.w}
        height={size.h}
        className={`canvas-svg tool-${tool}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={() => {
          setCursor(null)
          setSnap(null)
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <defs>
          <marker id="arrowhead" markerWidth="7" markerHeight="7" refX="5.5" refY="3.5" orient="auto">
            <path d="M0,0 L7,3.5 L0,7 Z" className="anchor-arrowhead" />
          </marker>
        </defs>
        <g className="grid">{gridLines}</g>

        <g className="guides">{guideEls}</g>

        {/* Origin marker */}
        <g className="origin">
          <line x1={origin.x - 9} y1={origin.y} x2={origin.x + 9} y2={origin.y} />
          <line x1={origin.x} y1={origin.y - 9} x2={origin.x} y2={origin.y + 9} />
          <circle cx={origin.x} cy={origin.y} r={3} />
          <text x={origin.x + 10} y={origin.y - 8} className="origin-label">
            origin (0, 0)
          </text>
        </g>

        <PlanScene
          rooms={plan.rooms}
          view={view}
          unit={plan.unit}
          selection={selection}
          showHandles={showHandles}
        />

        <g className="draft">{draftEls}</g>

        {/* Snap indicator while placing points. */}
        {(tool === 'walls' || tool === 'trace' || tool === 'measure') && snap && (
          <g className={`snap snap-${snap.kind}`}>
            <circle cx={toS(snap.point).x} cy={toS(snap.point).y} r={8} className="snap-ring" />
            <circle cx={toS(snap.point).x} cy={toS(snap.point).y} r={2} className="snap-dot" />
            <text x={toS(snap.point).x + 11} y={toS(snap.point).y - 9} className="snap-text">
              {SNAP_KIND_LABEL[snap.kind]}
            </text>
          </g>
        )}
      </svg>

      {!mobile && <div className="canvas-hint">{hint}</div>}

      <div className="canvas-controls">
        {!mobile && <button onClick={() => zoomBy(1.2)} title="Zoom in">+</button>}
        {!mobile && <button onClick={() => zoomBy(1 / 1.2)} title="Zoom out">−</button>}
        <button onClick={fit} title="Fit to plan">Fit</button>
      </div>

      {!mobile && (
        <div className="canvas-readout">
          {cursor ? `x ${cursor.x.toFixed(2)} m,  y ${cursor.y.toFixed(2)} m` : `${Math.round(view.scale)} px/m`}
        </div>
      )}
    </div>
  )
}
