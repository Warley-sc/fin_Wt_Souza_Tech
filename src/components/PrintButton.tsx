export function PrintButton() {
  return (
    <div className="noprint">
      <div className="chips"><button className="btn" onClick={() => window.print()}>Imprimir ou salvar em PDF</button></div>
      <div className="mut" style={{ fontSize: 12, marginTop: 4 }}>Na janela que abrir, escolha “Salvar como PDF” como destino.</div>
    </div>
  )
}
