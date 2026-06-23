import { useEffect, useState } from 'react'
import { usePlan } from '../store/planStore'
import type { UnitSystem } from '../types'
import { parseLength } from '../lib/units'

/** Plain numeric text for the active entry unit (meters, or feet for imperial). */
function toEntry(meters: number, unit: UnitSystem): string {
  return unit === 'imperial' ? (meters / 0.3048).toFixed(2) : meters.toFixed(2)
}

interface Props {
  label: string
  meters: number
  onCommit: (meters: number) => void
  /** Minimum accepted value in meters (0 for distances, ~0.05 for sizes). */
  minValue?: number
}

/** A unit-aware length input that parses "3.4", "340cm", "11' 6\"", etc. */
export function LengthField({ label, meters, onCommit, minValue = 0.05 }: Props) {
  const unit = usePlan((s) => s.plan.unit)
  const [text, setText] = useState('')
  const [focused, setFocused] = useState(false)

  // Reflect the external value when not actively editing.
  useEffect(() => {
    if (!focused) setText(toEntry(meters, unit))
  }, [meters, unit, focused])

  const apply = (value: string) => {
    const m = parseLength(value, unit)
    if (m !== null && m >= minValue) onCommit(m)
  }

  return (
    <div className="field">
      <label>{label}</label>
      <input
        value={text}
        onFocus={() => setFocused(true)}
        onChange={(e) => {
          setText(e.target.value)
          apply(e.target.value)
        }}
        onBlur={() => {
          setFocused(false)
          setText(toEntry(meters, unit))
        }}
      />
    </div>
  )
}
