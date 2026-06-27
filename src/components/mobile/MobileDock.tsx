import { useEffect, useState } from 'react'
import { usePlan } from '../../store/planStore'
import { distance, polygonArea } from '../../lib/geometry'
import { entryUnitLabel, formatArea, formatLength, parseLength } from '../../lib/units'
import { LengthField } from '../LengthField'
import { OPENING_LABEL, OpeningEditor, RoomPanel } from '../Sidebar'

// The dock is a slim, contextual control strip that sits BELOW the canvas (the
// canvas flexes above it), so it never covers what you're drawing.

const DIRS: Array<[string, number]> = [
  ['N', 0],
  ['NE', 45],
  ['E', 90],
  ['SE', 135],
  ['S', 180],
  ['SW', 225],
  ['W', 270],
  ['NW', 315],
]

function RectDock() {
  const rectSize = usePlan((s) => s.rectSize)
  const setRectSize = usePlan((s) => s.setRectSize)
  const unit = usePlan((s) => s.plan.unit)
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
      </div>
      <p className="m-hint">Tap the canvas to drop the room.</p>
    </div>
  )
}

function WallsDock() {
  const draft = usePlan((s) => s.draft)
  const unit = usePlan((s) => s.plan.unit)
  const startDraft = usePlan((s) => s.startDraft)
  const commitSegment = usePlan((s) => s.commitSegment)
  const undoSegment = usePlan((s) => s.undoSegment)
  const closeDraft = usePlan((s) => s.closeDraft)
  const completeRectangle = usePlan((s) => s.completeRectangle)
  const cancelDraft = usePlan((s) => s.cancelDraft)
  const setPending = usePlan((s) => s.setPending)

  const [lengthStr, setLengthStr] = useState('')
  const [bearing, setBearing] = useState(90)
  const meters = parseLength(lengthStr, unit)
  const valid = meters !== null && meters > 0

  useEffect(() => {
    if (draft && valid) setPending({ length: meters as number, bearingDeg: bearing })
    else setPending(null)
  }, [draft, valid, meters, bearing, setPending])
  useEffect(() => () => setPending(null), [setPending])

  const addWall = () => {
    if (!draft || !valid) return
    commitSegment(meters as number, bearing)
    setLengthStr('')
  }

  if (!draft) {
    return (
      <div className="m-dock">
        <button className="m-btn primary block" onClick={() => startDraft({ x: 0, y: 0 })}>
          Start at origin (0, 0)
        </button>
        <p className="m-hint">…or tap the canvas to set the first corner. Snaps to existing corners.</p>
      </div>
    )
  }

  const v = draft.vertices
  const walls = v.length - 1
  const closing = v.length >= 2 ? distance(v[v.length - 1], v[0]) : 0

  return (
    <div className="m-dock">
      <div className="m-dir-strip">
        {DIRS.map(([label, deg]) => (
          <button
            key={label}
            className={bearing === deg ? 'active' : ''}
            onClick={() => setBearing(deg)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="m-dock-row m-walls-entry">
        <input
          className="m-length"
          inputMode="decimal"
          placeholder={`wall length (${entryUnitLabel(unit)})`}
          value={lengthStr}
          onChange={(e) => setLengthStr(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') addWall()
          }}
        />
        <button className="m-btn primary" disabled={!valid} onClick={addWall}>
          Add ►
        </button>
      </div>
      <div className="m-walls-status">
        <span className="muted">
          {walls} wall{walls === 1 ? '' : 's'}
          {v.length >= 2 ? ` · closes ${formatLength(closing, unit)}` : ''}
        </span>
        <div className="m-walls-actions">
          {v.length > 1 && (
            <button className="m-btn sm" onClick={undoSegment} title="Undo last wall">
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

function SelectDock() {
  const plan = usePlan((s) => s.plan)
  const selection = usePlan((s) => s.selection)
  const unit = usePlan((s) => s.plan.unit)
  const deleteRoom = usePlan((s) => s.deleteRoom)
  const deleteOpening = usePlan((s) => s.deleteOpening)
  const [expanded, setExpanded] = useState(false)

  const room = plan.rooms.find((r) => r.id === selection.roomId) || null
  const opening = room?.openings.find((o) => o.id === selection.openingId) || null

  // Collapse the editor whenever the selection changes.
  useEffect(() => {
    setExpanded(false)
  }, [selection.roomId, selection.openingId])

  if (!room) {
    // Nothing selected -> no dock, so the canvas gets the whole screen.
    return null
  }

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
  if (tool === 'rect') return <RectDock />
  if (tool === 'walls') return <WallsDock />
  if (tool === 'door' || tool === 'window' || tool === 'hollow') return <OpeningsDock />
  return <SelectDock />
}
