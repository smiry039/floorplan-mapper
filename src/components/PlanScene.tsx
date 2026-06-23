import { useMemo } from 'react'
import type { Point, Room, UnitSystem } from '../types'
import type { Selection } from '../store/planStore'
import {
  add,
  closestPointOnSegment,
  lerp,
  normalize,
  polygonArea,
  polygonCentroid,
  scale,
  sub,
} from '../lib/geometry'
import { formatArea, formatLength } from '../lib/units'
import { screenDir, worldToScreen, type View } from '../lib/view'
import { buildWallModel, solidSpans, type OpeningRender } from '../lib/wallModel'

interface Props {
  rooms: Room[]
  view: View
  unit: UnitSystem
  selection: Selection
  showHandles: boolean
}

/** Drawn wall thickness in meters (rendered as solid-black poché). */
const WALL_THICKNESS_M = 0.12
/** Shared (interior party) walls are drawn a touch thinner than outer walls. */
const SHARED_WALL_THICKNESS_M = 0.08

const clampPx = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

function uprightAngle(aS: Point, bS: Point): number {
  let ang = (Math.atan2(bS.y - aS.y, bS.x - aS.x) * 180) / Math.PI
  if (ang > 90) ang -= 180
  if (ang < -90) ang += 180
  return ang
}

/** Render one door/window symbol from its absolute world geometry. */
function OpeningSymbol({ o, view, selected }: { o: OpeningRender; view: View; selected: boolean }) {
  // A hollow opening is just a gap in the wall (created by the wall model);
  // there is no door/window symbol to draw.
  if (o.type === 'hollow') return null

  const toS = (p: Point) => worldToScreen(view, p)
  const cls = selected ? 'opening selected' : 'opening'
  // Detail line weights scale with zoom so they stay proportional to the walls.
  const glassPx = clampPx(0.035 * view.scale, 1.2, 9)
  const leafPx = clampPx(0.04 * view.scale, 1.4, 10)
  const arcPx = clampPx(0.026 * view.scale, 1, 7)

  if (o.type === 'window') {
    const off = WALL_THICKNESS_M / 2
    const inN = o.interiorNormal
    const exN = scale(inN, -1)
    const ca = toS(o.jambA)
    const cb = toS(o.jambB)
    const g1a = toS(add(o.jambA, scale(inN, off)))
    const g1b = toS(add(o.jambB, scale(inN, off)))
    const g2a = toS(add(o.jambA, scale(exN, off)))
    const g2b = toS(add(o.jambB, scale(exN, off)))
    return (
      <g className={cls}>
        <line x1={ca.x} y1={ca.y} x2={cb.x} y2={cb.y} strokeWidth={glassPx} className="window-center" />
        <line x1={g1a.x} y1={g1a.y} x2={g1b.x} y2={g1b.y} strokeWidth={glassPx} className="window-glass" />
        <line x1={g2a.x} y1={g2a.y} x2={g2b.x} y2={g2b.y} strokeWidth={glassPx} className="window-glass" />
      </g>
    )
  }

  const hinge = o.hingeAtA ? o.jambA : o.jambB
  const other = o.hingeAtA ? o.jambB : o.jambA
  const swingN = o.swingInterior ? o.interiorNormal : scale(o.interiorNormal, -1)
  const leafEnd = add(hinge, scale(swingN, o.width))
  const hs = toS(hinge)
  const os = toS(other)
  const le = toS(leafEnd)
  const r = o.width * view.scale
  // Sweep so the arc is the quarter-circle centred on the hinge (concave toward
  // the hinge, tracing the door's free edge), not its convex mirror image.
  const crossZ = (os.x - hs.x) * (le.y - hs.y) - (os.y - hs.y) * (le.x - hs.x)
  const sweep = crossZ < 0 ? 0 : 1
  const arc = `M ${os.x} ${os.y} A ${r} ${r} 0 0 ${sweep} ${le.x} ${le.y}`
  return (
    <g className={cls}>
      <path d={arc} strokeWidth={arcPx} className="door-arc" />
      <line x1={hs.x} y1={hs.y} x2={le.x} y2={le.y} strokeWidth={leafPx} className="door-leaf" />
    </g>
  )
}

/**
 * Draws the whole document in type layers (fills, then walls, then openings,
 * then labels) so a later room never paints over an earlier room's walls or
 * openings. Walls/openings come from the merged wall model, so shared walls
 * are genuinely shared.
 */
export function PlanScene({ rooms, view, unit, selection, showHandles }: Props) {
  const model = useMemo(() => buildWallModel(rooms), [rooms])
  const toS = (p: Point) => worldToScreen(view, p)
  // Wall thickness in screen px, scaling with zoom; shared walls a bit thinner.
  const thicknessPx = (shared: boolean) =>
    clampPx((shared ? SHARED_WALL_THICKNESS_M : WALL_THICKNESS_M) * view.scale, 3, 20)

  const selOpening = selection.openingId
    ? model.openings.find((o) => o.id === selection.openingId)
    : undefined
  const selOpeningMid = selOpening ? lerp(selOpening.jambA, selOpening.jambB, 0.5) : null

  // --- Walls + per-segment dimension labels --------------------------------
  const wallEls: JSX.Element[] = []
  const wallLabels: JSX.Element[] = []
  model.segments.forEach((seg, k) => {
    const u = normalize(sub(seg.b, seg.a))
    const onSelectedRoom = selection.roomId ? seg.roomIds.includes(selection.roomId) : false
    let cls = seg.shared ? 'wall shared-wall' : 'wall'
    if (onSelectedRoom) cls += ' selected'

    for (const [s, e] of solidSpans(seg.length, seg.gaps)) {
      const p1 = toS(add(seg.a, scale(u, s)))
      const p2 = toS(add(seg.a, scale(u, e)))
      wallEls.push(
        <line key={`w-${k}-${s.toFixed(3)}`} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} strokeWidth={thicknessPx(seg.shared)} className={cls} />,
      )
    }

    // Skip the wall's own label when the selected opening sits on it (a
    // detailed anchor chain is drawn there instead).
    const carriesSelected =
      selOpeningMid && closestPointOnSegment(selOpeningMid, seg.a, seg.b).dist < 0.05
    if (carriesSelected) return

    const aS = toS(seg.a)
    const bS = toS(seg.b)
    const ang = uprightAngle(aS, bS)
    const midWorld = lerp(seg.a, seg.b, 0.5)
    if (seg.shared) {
      const m = toS(midWorld)
      wallLabels.push(
        <text key={`wl-${k}`} x={m.x} y={m.y} transform={`rotate(${ang} ${m.x} ${m.y})`} className="shared-label" textAnchor="middle" dominantBaseline="middle">
          {formatLength(seg.length, unit)} · shared
        </text>,
      )
    } else {
      const ext = seg.exteriorNormal ? screenDir(seg.exteriorNormal) : { x: 0, y: 0 }
      const m = toS(midWorld)
      const lx = m.x + ext.x * 15
      const ly = m.y + ext.y * 15
      wallLabels.push(
        <text key={`wl-${k}`} x={lx} y={ly} transform={`rotate(${ang} ${lx} ${ly})`} className="dim-label" textAnchor="middle" dominantBaseline="middle">
          {formatLength(seg.length, unit)}
        </text>,
      )
    }
  })

  // --- Anchor dimensions for the selected opening --------------------------
  const openingDims: JSX.Element[] = []
  if (selOpening) {
    const o = selOpening
    const u = normalize(sub(o.edgeB, o.edgeA))
    const eLen = sub(o.edgeB, o.edgeA)
    const edgeLen = Math.hypot(eLen.x, eLen.y)
    const dir = screenDir(scale(o.interiorNormal, -1)) // exterior side
    const off = 17
    const ts = [0, o.offset, o.offset + o.width, edgeLen]
    const marks = ts.map((t) => {
      const wall = toS(add(o.edgeA, scale(u, t)))
      return { wall, dim: { x: wall.x + dir.x * off, y: wall.y + dir.y * off } }
    })
    marks.forEach((m, idx) =>
      openingDims.push(
        <line key={`odt-${idx}`} x1={m.wall.x} y1={m.wall.y} x2={m.dim.x} y2={m.dim.y} className="opening-dim-tick" />,
      ),
    )
    const ang = uprightAngle(toS(o.edgeA), toS(o.edgeB))
    const spans: Array<[number, number, number]> = [
      [0, 1, o.offset],
      [1, 2, o.width],
      [2, 3, edgeLen - o.offset - o.width],
    ]
    for (const [i0, i1, val] of spans) {
      if (val < 0.005) continue
      const m0 = marks[i0].dim
      const m1 = marks[i1].dim
      const mx = (m0.x + m1.x) / 2
      const my = (m0.y + m1.y) / 2
      openingDims.push(
        <line key={`ods-${i0}`} x1={m0.x} y1={m0.y} x2={m1.x} y2={m1.y} className="opening-dim-line" />,
        <text key={`odl-${i0}`} x={mx} y={my} transform={`rotate(${ang} ${mx} ${my})`} className="opening-dim-text" textAnchor="middle" dominantBaseline="middle">
          {formatLength(val, unit)}
        </text>,
      )
    }
  }

  return (
    <>
      <g className="fills">
        {rooms.map((room) =>
          room.vertices.length >= 3 ? (
            <polygon
              key={room.id}
              points={room.vertices.map((p) => { const s = toS(p); return `${s.x},${s.y}` }).join(' ')}
              className={room.id === selection.roomId ? 'room-fill selected' : 'room-fill'}
              style={{ fill: room.color }}
            />
          ) : null,
        )}
      </g>

      <g className="walls">{wallEls}</g>
      <g className="openings">
        {model.openings.map((o) => (
          <OpeningSymbol key={o.id} o={o} view={view} selected={o.id === selection.openingId} />
        ))}
      </g>
      <g className="wall-labels">{wallLabels}</g>
      <g className="opening-dims">{openingDims}</g>

      <g className="room-labels">
        {rooms.map((room) => {
          if (room.vertices.length < 3) return null
          const c = toS(polygonCentroid(room.vertices))
          return (
            <g key={room.id}>
              <text x={c.x} y={c.y - 6} className="room-name" textAnchor="middle">
                {room.name}
              </text>
              <text x={c.x} y={c.y + 12} className="room-area" textAnchor="middle">
                {formatArea(polygonArea(room.vertices), unit)}
              </text>
            </g>
          )
        })}
      </g>

      {showHandles && selection.roomId && (
        <g className="handles">
          {rooms
            .find((r) => r.id === selection.roomId)
            ?.vertices.map((p, i) => {
              const s = toS(p)
              return <circle key={i} cx={s.x} cy={s.y} r={5} className="vertex-handle" />
            })}
        </g>
      )}
    </>
  )
}
