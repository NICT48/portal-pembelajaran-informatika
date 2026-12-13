import type { ClassRoom } from '../lib/types'

export default function ClassSelector({
  label = 'Kelas penerima',
  classes,
  selectedIds,
  onChange,
  helperText,
}: {
  label?: string
  classes: ClassRoom[]
  selectedIds: string[]
  onChange: (nextIds: string[]) => void
  helperText?: string
}) {
  function toggle(id: string) {
    onChange(
      selectedIds.includes(id)
        ? selectedIds.filter((item) => item !== id)
        : [...selectedIds, id]
    )
  }

  return (
    <div className="field">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
        }}
      >
        <span>
          {label} ({selectedIds.length} dipilih)
        </span>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            type="button"
            className="mini-chip-btn"
            onClick={() => onChange(classes.map((c) => c.id))}
          >
            Pilih Semua
          </button>
          {selectedIds.length > 0 && (
            <button
              type="button"
              className="mini-chip-btn"
              onClick={() => onChange([])}
            >
              Reset
            </button>
          )}
        </div>
      </div>

      <div className="class-check-grid">
        {classes.map((c) => {
          const checked = selectedIds.includes(c.id)
          return (
            <label key={c.id} className={`class-check-item ${checked ? 'checked' : ''}`}>
              <input type="checkbox" checked={checked} onChange={() => toggle(c.id)} />
              <span>{c.name}</span>
            </label>
          )
        })}
      </div>

      {helperText && <small>{helperText}</small>}
    </div>
  )
}

