// Botão de liga e desliga usado em todas as configurações.
export function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: () => void }) {
  return (
    <button type="button" className={`sw ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={onChange}>
      <span className="knob" />
    </button>
  )
}
