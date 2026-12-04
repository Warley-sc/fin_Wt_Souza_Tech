import { useState } from 'react'

export type Option = [id: string, label: string]

// Lista de escolha no estilo do protótipo (botão que abre as opções).
export function Drop({ label, value, options, onPick, placeholder = 'Selecionar', disabled = false }: {
  label: string
  value: string
  options: Option[]
  onPick: (id: string) => void
  placeholder?: string
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const current = options.find(([id]) => id === value)
  return (
    <div
      className="drop"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
    >
      <span>{label}</span>
      <button type="button" className="btn dropbtn" aria-haspopup="listbox" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>
        <span>{current ? current[1] : placeholder}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="options" role="listbox" aria-label={label}>
          {options.map(([id, text]) => (
            <button
              type="button"
              key={id}
              role="option"
              aria-selected={id === value}
              className={`nav ${id === value ? 'sel' : ''}`}
              onClick={() => {
                onPick(id)
                setOpen(false)
              }}
            >
              {text}
            </button>
          ))}
          {options.length === 0 && <span className="mut" style={{ padding: 8 }}>Nada para escolher.</span>}
        </div>
      )}
    </div>
  )
}
