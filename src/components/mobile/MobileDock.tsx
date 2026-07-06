import { useEffect, useRef, useState } from 'react'
import { usePlan } from '../../store/planStore'
import { distance, polygonArea } from '../../lib/geometry'
import { entryUnitLabel, formatArea, formatLength, parseLength } from '../../lib/units'
import { LengthField } from '../LengthField'
import { OPENING_LABEL, OpeningEditor, RoomPanel } from '../Sidebar'

// Contextual dock: slim, tool-specific controls that sit BELOW the canvas so
// the drawing is never covered.

/** Direction choices for measuring, ortho-first with a custom-angle escape. */
const DIRS: Array<{ icon: string; deg: number; label: string }> = [
  { icon: '→', deg: 90, label: 'East' },
  { icon: '↑', deg: 0, label: 'North' },
  { icon: '←', deg: 270, label: 'West' },
  { icon: '↓', deg: 180, label: 'South' },
]

// ---------------------------------------------------------------- Measure --
function MeasureDock() {
  const measure = usePlan((s) => s.measure)
  const plan = usePlan((s) => s.plan)
  const unit = usePlan((s) => s.plan.unit)
  const setMeasureAnchor = usePlan((s) => s.setMeasureAnchor)
  const setMeasureDir = usePlan((s) => s.setMeasureDir)
  const addMeasurement = usePlan((s) => s.addMeasurement)
  const clearGuides = usePlan((s) => s.clearGuides)
  const undo = usePlan((s) => s.undo)

  const [distStr, setDistStr] = useState('')
  const [angleOpen, setAngleOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const meters = parseLength(distStr, unit)
  const valid = meters !== null && meters > 0
  const isOrtho = DIRS.some((d) => d.deg === measure.dirDeg)

  const addMark = () => {
    if (!valid) return
    addMeasurement(meters as number)
    setDistStr('')
    inputRef.current?.focus()
  }

  if (!measure.anchor) {
    return (
      <div className="m-dock">
        <p className="m-hint big">
          Tap the plan where your tape is hooked — the anchor. It snaps to guide crossings and
          corners.
        </p>
        <button className="m-btn primary block" onClick={() => setMeasureAnchor({ x: 0, y: 0 })}>
          ⌖ Anchor at origin (0, 0)
        </button>
      </div>
    )
  }

  return (
    <div className="m-dock">
      <div className="m-measure-row">
        <div className="m-dirs">
          {DIRS.map((d) => (
            <button
              key={d.deg}
              className={measure.dirDeg === d.deg ? 'active' : ''}
              aria-label={d.label}
              onClick={() => {
                setMeasureDir(d.deg)
                setAngleOpen(false)
                inputRef.current?.focus()
              }}
            >
              {d.icon}
            </button>
          ))}
          <button
            className={!isOrtho || angleOpen ? 'active' : ''}
            aria-label="Custom angle"
            onClick={() => setAngleOpen((o) => !o)}
          >
            ∠
          </button>
        </div>
      </div>

      {angleOpen && (
        <div className="m-angle-row">
          <input
            type="number"
            inputMode="numeric"
            value={Math.round(measure.dirDeg)}
            onChange={(e) => {
              const n = Number(e.target.value)
              if (!Number.isNaN(n)) setMeasureDir(n)
            }}
          />
          <span className="muted">° clockwise from north</span>
        </div>
      )}

      <div className="m-measure-entry">
        <input
          ref={inputRef}
          className="m-length"
          inputMode="decimal"
          enterKeyHint="done"
          placeholder={`distance from anchor (${entryUnitLabel(unit)})`}
          value={distStr}
          onChange={(e) => setDistStr(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') addMark()
          }}
        />
        <button className="m-btn primary" disabled={!valid} onClick={addMark}>
          Mark
        </button>
      </div>

      <div className="m-measure-status">
        <span className="muted">
          {plan.guides.length} guide{plan.guides.length === 1 ? '' : 's'} · tap plan to re-anchor
        </span>
        <div className="m-walls-actions">
          <button className="m-btn sm" onClick={undo} title="Undo last mark">
            ↺
          </button>
          <button
            className="m-btn sm danger"
            onClick={() => {
              if (plan.guides.length === 0 || confirm('Clear all guides and marks?')) clearGuides()
            }}
          >
            Clear
          </button>
        </div>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ Trace --
function TraceDock() {
  const draft = usePlan((s) => s.draft)
  const unit = usePlan((s) => s.plan.unit)
  const guides = usePlan((s) => s.plan.guides)
  const closeDraft = usePlan((s) => s.closeDraft)
  const completeRectangle = usePlan((s) => s.completeRectangle)
  const cancelDraft = usePlan((s) => s.cancelDraft)
  const undoSegment = usePlan((s) => s.undoSegment)
  const setTool = usePlan((s) => s.setTool)

  if (!draft) {
    return (
      <div className="m-dock">
        <p className="m-hint big">
          {guides.length > 0
            ? 'Tap the guide crossings to trace the room, corner by corner.'
            : 'No guides yet — Measure first, or trace freely on the grid.'}
        </p>
        <button className="m-btn block" onClick={() => setTool('rect')}>
          ▭ Quick rectangle instead
        </button>
      </div>
    )
  }

  const v = draft.vertices
  const lastLen = v.length >= 2 ? distance(v[v.length - 2], v[v.length - 1]) : null
  const closing = v.length >= 2 ? distance(v[v.length - 1], v[0]) : 0

  return (
    <div className="m-dock">
      <div className="m-walls-status">
        <span className="muted">
          {v.length} point{v.length === 1 ? '' : 's'}
          {lastLen !== null ? ` · last ${formatLength(lastLen, unit)}` : ''}
          {v.length >= 3 ? ` · closes ${formatLength(closing, unit)}` : ''}
        </span>
        <div className="m-walls-actions">
          {v.length > 1 && (
            <button className="m-btn sm" onClick={undoSegment} title="Undo last point">
              ↺
            </button>
          )}
          {v.length === 3 && (
            <button className="m-btn sm" onClick={completeRectangle} title="Complete as rectangle">
              ▭
            </button>
          )}
          <button className="m-btn sm success" disabled={v.length < 3} onClick={closeDraft}>
            Close ✓
          </button>
          <button className="m-btn sm" onClick={cancelDraft} title="Cancel">
            ✕
          </button>
        </div>
      </div>
    </div>
  )
}

// ------------------------------------------------------- Quick rectangle --
function RectDock() {
  const rectSize = usePlan((s) => s.rectSize)
  const setRectSize = usePlan((s) => s.setRectSize)
  const unit = usePlan((s) => s.plan.unit)
  const setTool = usePlan((s) => s.setTool)
  return (
    <div className="m-dock">
      <div className="m-dock-row">
        <LengthField
          label={`Width (${entryUnitLabel(unit)})`}
          meters={rectSize.width}
          onCommit={(m) => setRectSize(m, rectSize.height)}
        />
        <LengthField
          label={`Length (${entryUnitLabel(unit)})`}
          meters={rectSize.height}
          onCommit={(m) => setRectSize(rectSize.width, m)}
        />
        <button className="m-btn sm" onClick={() => setTool('trace')} title="Back to trace">
          ✕
        </button>
      </div>
      <p className="m-hint">Tap the plan to drop the room.</p>
    </div>
  )
}

// --------------------------------------------------------------- Openings --
function OpeningsDock() {
  const tool = usePlan((s) => s.tool)
  const setTool = usePlan((s) => s.setTool)
  const label = tool === 'hollow' ? 'gap' : tool
  return (
    <div className="m-dock">
      <div className="m-seg">
        <button className={tool === 'door' ? 'active' : ''} onClick={() => setTool('door')}>
          🚪 Door
        </button>
        <button className={tool === 'window' ? 'active' : ''} onClick={() => setTool('window')}>
          🪟 Window
        </button>
        <button className={tool === 'hollow' ? 'active' : ''} onClick={() => setTool('hollow')}>
          ⬚ Gap
        </button>
      </div>
      <p className="m-hint">Tap a wall to add a {label}. Then tap it to fine-tune.</p>
    </div>
  )
}

// ------------------------------------------------------------------- Edit --
function SelectDock() {
  const plan = usePlan((s) => s.plan)
  const selection = usePlan((s) => s.selection)
  const unit = usePlan((s) => s.plan.unit)
  const deleteRoom = usePlan((s) => s.deleteRoom)
  const deleteOpening = usePlan((s) => s.deleteOpening)
  const [expanded, setExpanded] = useState(false)

  const room = plan.rooms.find((r) => r.id === selection.roomId) || null
  const opening = room?.openings.find((o) => o.id === selection.openingId) || null

  useEffect(() => {
    setExpanded(false)
  }, [selection.roomId, selection.openingId])

  if (!room) return null

  return (
    <div className="m-dock">
      <div className="m-select-summary">
        <div className="m-sel-info">
          <strong>{opening ? OPENING_LABEL[opening.type] : room.name}</strong>
          <span className="muted">
            {opening
              ? formatLength(opening.width, unit)
              : formatArea(polygonArea(room.vertices), unit)}
          </span>
        </div>
        <button className="m-btn sm" onClick={() => setExpanded((e) => !e)}>
          {expanded ? 'Done' : 'Edit'}
        </button>
        <button
          className="m-btn sm danger"
          onClick={() => (opening ? deleteOpening(room.id, opening.id) : deleteRoom(room.id))}
        >
          Delete
        </button>
      </div>
      {expanded && (
        <div className="m-edit-sheet">
          {opening ? <OpeningEditor room={room} opening={opening} /> : <RoomPanel room={room} />}
        </div>
      )}
    </div>
  )
}

export function MobileDock() {
  const tool = usePlan((s) => s.tool)
  if (tool === 'measure') return <MeasureDock />
  if (tool === 'trace' || tool === 'walls') return <TraceDock />
  if (tool === 'rect') return <RectDock />
  if (tool === 'door' || tool === 'window' || tool === 'hollow') return <OpeningsDock />
  return <SelectDock />
}
