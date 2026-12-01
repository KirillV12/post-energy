import { useState } from 'react'
import { branches, exportCsv, formatMonth, latestMeters, meterKey, money, number, relativeMonth, resources, round } from './demoData.js'

export function BranchOptions() {
  return branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)
}

export function ResourceOptions() {
  return Object.entries(resources).map(([id, resource]) => <option key={id} value={id}>{resource.label}</option>)
}

function calculateReading(latest, tariffs, branchId, resource, month, rawValue) {
  if (!branches.some((branch) => branch.id === branchId) || !Object.hasOwn(resources, resource)) {
    throw new Error('Проверьте индекс отделения и код ресурса.')
  }
  const previous = latest.get(meterKey(branchId, resource))
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month <= previous.month || month > relativeMonth(0)) {
    throw new Error(`Укажите месяц после ${formatMonth(previous.month)}, не позже текущего месяца.`)
  }
  const input = rawValue.trim().replace(',', '.')
  const value = Number(input)
  if (!/^\d+(\.\d{1,3})?$/.test(input) || !Number.isFinite(value) || value > 1e9) {
    throw new Error('Укажите показание от 0 до 1 млрд, до трёх знаков после запятой.')
  }
  if (value < previous.value) throw new Error('Новое показание ниже предыдущего.')
  const consumption = round(value - previous.value)
  const tariff = tariffs[resource]
  return { branchId, resource, month, value, consumption, tariff, cost: round(consumption * tariff) }
}

export default function Readings({ demo, updateDemo }) {
  const [branchId, setBranchId] = useState(branches[0].id)
  const [resource, setResource] = useState('electricity')
  const [month, setMonth] = useState(relativeMonth(0))
  const [value, setValue] = useState('')
  const [feedback, setFeedback] = useState(null)
  const [importing, setImporting] = useState(false)
  const latest = latestMeters(demo.readings)
  const previous = latest.get(meterKey(branchId, resource))
  let preview
  let validation
  if (value) {
    try {
      preview = calculateReading(latest, demo.tariffs, branchId, resource, month, value)
    } catch (error) {
      validation = error.message
    }
  }

  function save(event) {
    event.preventDefault()
    if (!preview) return
    updateDemo((current) => ({ ...current, readings: [...current.readings, { ...preview, source: 'Вручную' }] }))
    setValue('')
    setFeedback({ text: `Показание сохранено. Стоимость: ${money(preview.cost)}.` })
  }

  async function importCsv(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    setImporting(true)
    try {
      if (file.size > 200_000) throw new Error('Размер файла должен быть до 200 КБ.')
      const lines = (await file.text()).trim().split(/\r?\n/)
      if (lines.shift()?.trim() !== 'branch_id;resource;month;value' || !lines.length) {
        throw new Error('Используйте заголовок и формат из шаблона CSV.')
      }
      const rows = lines.map((line, index) => {
        const cells = line.split(';').map((cell) => cell.trim())
        if (cells.length !== 4) throw new Error(`Строка ${index + 2}: требуется четыре значения.`)
        return { cells, line: index + 2 }
      }).sort((a, b) => a.cells[2].localeCompare(b.cells[2]))
      const imported = rows.map(({ cells, line }) => {
        try {
          const reading = calculateReading(latest, demo.tariffs, ...cells)
          latest.set(meterKey(reading.branchId, reading.resource), reading)
          return { ...reading, source: 'CSV' }
        } catch (error) {
          throw new Error(`Строка ${line}: ${error.message}`, { cause: error })
        }
      })
      updateDemo((current) => ({ ...current, readings: [...current.readings, ...imported] }))
      setFeedback({ text: `Импортировано показаний: ${imported.length}.` })
    } catch (error) {
      setFeedback({ text: error.message, error: true })
    } finally {
      setImporting(false)
    }
  }

  const uploaded = demo.readings.filter((reading) => reading.source !== 'Демо').toReversed()
  return <>
    <section className="panel">
      <h2>Новое показание</h2>
      <form onSubmit={save}>
        <div className="controls">
          <label>Отделение<select value={branchId} onChange={(event) => setBranchId(event.target.value)}><BranchOptions /></select></label>
          <label>Ресурс<select value={resource} onChange={(event) => setResource(event.target.value)}><ResourceOptions /></select></label>
          <label>Месяц<input type="month" required value={month} max={relativeMonth(0)} onChange={(event) => setMonth(event.target.value)} /></label>
          <label>Текущее показание<input required inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)} /></label>
        </div>
        <p>Предыдущее показание за {formatMonth(previous.month)} · <strong>{number(previous.value)} {resources[resource].unit}</strong></p>
        <p>Тариф · <strong>{money(demo.tariffs[resource])} / {resources[resource].unit}</strong></p>
        {preview && <p>Расход <strong>{number(preview.consumption)} {resources[resource].unit}</strong> · Стоимость <strong>{money(preview.cost)}</strong></p>}
        {validation && <p className="error">{validation}</p>}
        <button disabled={!preview || importing}>Сохранить показание</button>
      </form>
    </section>
    <section className="panel">
      <h2>Импорт показаний</h2>
      <p className="muted">Сохраните таблицу из Excel в CSV UTF‑8 с разделителем «;». Коды ресурсов: electricity, water, heat, gas.</p>
      <div className="controls">
        <label>Файл CSV<input type="file" accept=".csv,text/csv" disabled={importing} onChange={importCsv} /></label>
        <button className="secondary" type="button" onClick={() => {
          const example = latestMeters(demo.readings).get(meterKey(branchId, resource))
          const row = `${branchId};${resource};${relativeMonth(0)};${round(example.value + 10)}`
          const url = URL.createObjectURL(new Blob([`\uFEFFbranch_id;resource;month;value\r\n${row}\r\n`], { type: 'text/csv;charset=utf-8' }))
          const link = document.createElement('a')
          link.href = url
          link.download = 'readings-template.csv'
          link.click()
          setTimeout(() => URL.revokeObjectURL(url), 0)
        }}>Скачать шаблон</button>
      </div>
      {feedback && <p role="status" className={feedback.error ? 'error' : 'success'}>{feedback.text}</p>}
    </section>
    {!!uploaded.length && <section className="panel">
      <div className="section-head">
        <h2>Сохранённые показания</h2>
        <button className="secondary" onClick={() => exportCsv('readings.csv', [
          ['Индекс', 'Месяц', 'Ресурс', 'Показание', 'Расход', 'Стоимость, ₽'],
          ...uploaded.map((item) => [item.branchId, item.month, resources[item.resource].label, item.value, item.consumption, item.cost]),
        ])}>Скачать CSV</button>
      </div>
      <div className="table-scroll"><table>
        <thead><tr><th>Отделение</th><th>Месяц</th><th>Ресурс</th><th>Показание</th><th>Стоимость</th></tr></thead>
        <tbody>{uploaded.map((item) => <tr key={`${item.branchId}/${item.resource}/${item.month}`}>
          <td>{item.branchId}</td><td>{formatMonth(item.month)}</td><td>{resources[item.resource].label}</td>
          <td>{number(item.value)}</td><td>{money(item.cost)}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}
  </>
}
