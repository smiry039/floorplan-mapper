import { useState } from 'react'
import { usePlan } from '../store/planStore'
import { formatLength } from '../lib/units'
import { LengthField } from './LengthField'

interface Props {
  width: number
  offset: number
  wallLength: number
  onChange: (patch: { width: number; offset: number }) => void
}

/**
 * Edit an opening's size and position along its wall. You can anchor the
 * distance to either corner, and both corner gaps are shown live so the
 * numbers always read like a tape measure: ↤ d1 · width · d2 ↦.
 */
export function OpeningPositionEditor({ width, offset, wallLength, onChange }: Props) {
  const unit = usePlan((s) => s.plan.unit)
  const [anchor, setAnchor] = useState<'start' | 'end'>('start')

  const clampOffset = (off: number, w: number) => Math.max(0, Math.min(wallLength - w, off))
  const d1 = clampOffset(offset, width)
  const d2 = Math.max(0, wallLength - width - d1)

  const setWidth = (w: number) => {
    const ww = Math.min(w, wallLength)
    onChange({ width: ww, offset: clampOffset(offset, ww) })
  }
  const setDistance = (d: number) => {
    const off = anchor === 'start' ? d : wallLength - width - d
    onChange({ width, offset: clampOffset(off, width) })
  }

  return (
    <div className="opening-pos">
      <div className="row">
        <LengthField label="Width" meters={width} onCommit={setWidth} />
        <div className="field">
          <label>Anchor from</label>
          <select value={anchor} onChange={(e) => setAnchor(e.target.value as 'start' | 'end')}>
            <option value="start">Start corner</option>
            <option value="end">End corner</option>
          </select>
        </div>
      </div>
      <LengthField
        label={anchor === 'start' ? 'Distance from start corner' : 'Distance from end corner'}
        meters={anchor === 'start' ? d1 : d2}
        onCommit={setDistance}
        minValue={0}
      />
      <p className="opening-dims">
        <span>↤ {formatLength(d1, unit)}</span>
        <strong>{formatLength(width, unit)}</strong>
        <span>{formatLength(d2, unit)} ↦</span>
      </p>
    </div>
  )
}
