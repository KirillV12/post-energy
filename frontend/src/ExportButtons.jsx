import { useState } from 'react'
import { exportCsv } from './demoData.js'

export default function ExportButtons({ name, rows, disabled }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function excel() {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/export/xlsx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows: rows() }),
      })
      if (!response.ok) throw new Error('Выгрузка Excel не удалась. Повторите попытку.')
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = `${name}.xlsx`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return <div className="controls">
    <button type="button" className="secondary" disabled={disabled}
      onClick={() => exportCsv(`${name}.csv`, rows())}>Скачать CSV</button>
    <button type="button" className="secondary" disabled={disabled || busy} onClick={excel}>
      {busy ? 'Готовим Excel…' : 'Скачать Excel'}
    </button>
    {error && <span className="error" role="alert">{error}</span>}
  </div>
}
