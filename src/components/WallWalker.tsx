import { useEffect, useState } from 'react'
import { usePlan } from '../store/planStore'
import { distance, vectorToBearing, sub } from '../lib/geometry'
import { entryUnitLabel, formatLength, parseLength } from '../lib/units'
import { OpeningPositionEditor } from './OpeningPositionEditor'

const COMPASS: Array<{ label: string; bearing: number }> = [
  { label: 'NW', bearing: 315 },
  { label: 'N', bearing: 0 },
  { label: 'NE', bearing: 45 },
  { label: 'W', bearing: 270 },
  { label: '·', bearing: -1 },
  { label: 'E', bearing: 90 },
  { label: 'SW', bearing: 225 },
  { label: 'S', bearing: 180 },
  { label: 'SE', bearing: 135 },
]

function bearingLabel(deg: number): string {
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
  const idx = Math.round(((deg % 360) / 45)) % 8
  return names[(idx + 8) % 8]
}

export function WallWalker() {
  const draft = usePlan((s) => s.draft)
  const unit = usePlan((s) => s.plan.unit)
  const startDraft = usePlan((s) => s.startDraft)
  const commitSegment = usePlan((s) => s.commitSegment)
  const undoSegment = usePlan((s) => s.undoSegment)
  const closeDraft = usePlan((s) => s.closeDraft)
  const completeRectangle = usePlan((s) => s.completeRectangle)
  const cancelDraft = usePlan((s) => s.cancelDraft)
  const setPending = usePlan((s) => s.setPending)
  const addDraftOpening = usePlan((s) => s.addDraftOpening)
  const updateDraftOpening = usePlan((s) => s.updateDraftOpening)
  const removeDraftOpening = usePlan((s) => s.removeDraftOpening)

  const [lengthStr, setLengthStr] = useState('')
  const [bearing, setBearing] = useState(90) // default East

  const meters = parseLength(lengthStr, unit)
  const valid = meters !== null && meters > 0

  // Keep the on-canvas ghost segment in sync with the inputs.
  useEffect(() => {
    if (draft && valid) setPending({ length: meters as number, bearingDeg: bearing })
    else setPending(null)
  }, [draft, valid, meters, bearing, setPending])

  // Clear any ghost when this panel unmounts.
  useEffect(() => () => setPending(null), [setPending])

  const addWall = () => {
    if (!draft || !valid) return
    commitSegment(meters as number, bearing)
    setLengthStr('')
  }

  if (!draft) {
    return (
      <div className="panel">
        <p className="panel-help">
          Walk the walls: stand at a corner, then enter each wall’s length and direction. The plan
          builds out one wall at a time.
        </p>
        <button className="btn btn-primary block" onClick={() => startDraft({ x: 0, y: 0 })}>
          Start at the origin (0, 0)
        </button>
        <p className="panel-help muted">
          …or click on the canvas to set the first corner. It snaps to existing room corners,
          doors and windows — so you can start a new room right off a neighbouring one.
        </p>
      </div>
    )
  }

  const v = draft.vertices
  const closing = v.length >= 2 ? distance(v[v.length - 1], v[0]) : 0

  return (
    <div className="panel">
      <div className="field">
        <label>Wall length</label>
        <input
          autoFocus
          value={lengthStr}
          placeholder={`e.g. 3.5 (${entryUnitLabel(unit)})`}
          onChange={(e) => setLengthStr(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') addWall()
          }}
        />
      </div>

      <div className="field">
        <label>Direction</label>
        <div className="compass">
          {COMPASS.map((c) =>
            c.bearing < 0 ? (
              <span key="center" className="compass-center" />
            ) : (
              <button
                key={c.label}
                className={`compass-btn ${bearing === c.bearing ? 'active' : ''}`}
                onClick={() => setBearing(c.bearing)}
              >
                {c.label}
              </button>
            ),
          )}
        </div>
        <div className="bearing-row">
          <input
            type="number"
            value={bearing}
            min={0}
            max={359}
            onChange={(e) => {
              const n = Number(e.target.value)
              if (!Number.isNaN(n)) setBearing(((n % 360) + 360) % 360)
            }}
          />
          <span className="bearing-unit">° from North · {bearingLabel(bearing)}</span>
        </div>
      </div>

      <button className="btn btn-primary block" disabled={!valid} onClick={addWall}>
        Add wall ↵
      </button>

      <div className="draft-list">
        <div className="draft-list-head">
          <span>{v.length - 1} wall{v.length - 1 === 1 ? '' : 's'} so far</span>
          {v.length > 1 && (
            <button className="link" onClick={undoSegment}>
              undo last
            </button>
          )}
        </div>
        <ol>
          {v.slice(1).map((_pt, i) => {
            const segLen = distance(v[i], v[i + 1])
            const deg = Math.round(vectorToBearing(sub(v[i + 1], v[i])))
            const wallOps = draft.openings.filter((o) => o.wallIndex === i)
            return (
              <li key={i} className="draft-wall">
                <div className="draft-wall-main">
                  <span className="draft-wall-no">#{i + 1}</span>
                  <span>{formatLength(segLen, unit)}</span>
                  <span className="muted">{bearingLabel(deg)} ({deg}°)</span>
                  <span className="draft-wall-actions">
                    <button className="mini" title="Add a door on this wall" onClick={() => addDraftOpening(i, 'door')}>
                      +🚪
                    </button>
                    <button className="mini" title="Add a window on this wall" onClick={() => addDraftOpening(i, 'window')}>
                      +🪟
                    </button>
                    <button className="mini" title="Add a hollow opening on this wall" onClick={() => addDraftOpening(i, 'hollow')}>
                      +⬚
                    </button>
                  </span>
                </div>
                {wallOps.length > 0 && (
                  <ul className="draft-op-list">
                    {wallOps.map((o) => (
                      <li key={o.id} className="draft-op-item">
                        <div className="draft-op-head">
                          <span>{o.type === 'door' ? '🚪 Door' : o.type === 'window' ? '🪟 Window' : '⬚ Opening'}</span>
                          <button className="link" onClick={() => removeDraftOpening(o.id)}>
                            remove
                          </button>
                        </div>
                        <OpeningPositionEditor
                          width={o.width}
                          offset={o.offset}
                          wallLength={segLen}
                          onChange={(patch) => updateDraftOpening(o.id, patch)}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ol>
      </div>

      {v.length === 3 && (
        <button className="btn btn-primary block" onClick={completeRectangle}>
          ▭ Complete as rectangle
        </button>
      )}
      {v.length === 3 && (
        <p className="panel-help muted">
          Squares off the room from your two walls — assumes right angles. Or keep adding walls for
          a non-rectangular shape.
        </p>
      )}

      {v.length >= 3 && (
        <p className="panel-help">
          “Close room” adds a final wall of <strong>{formatLength(closing, unit)}</strong> back to
          the start — check it against your real measurement.
        </p>
      )}

      <div className="row">
        <button className="btn btn-success" disabled={v.length < 3} onClick={closeDraft}>
          Close room
        </button>
        <button className="btn" onClick={cancelDraft}>
          Cancel
        </button>
      </div>
    </div>
  )
}
