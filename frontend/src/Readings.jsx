import { useState } from 'react'
import { exportCsv, followingMonth, formatMonth, money, number, relativeMonth, resources, round, tariffFor } from './demoData.js'

import { api } from './api.js'

export function BranchOptions({ branches }) {
  return branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)
}

export function ResourceOptions({ options = Object.keys(resources) }) {
  return options.map((id) => <option key={id} value={id}>{resources[id].label}</option>)
}

function calculateReading(demo, latest, branchId, resource, month, rawValue) {
  const branch = demo.branches.find((item) => item.id === branchId)
  const previous = latest.get(`${branchId}/${resource}`)
  if (!branch || !previous) {
    throw new Error('Проверьте индекс отделения и код ресурса.')
  }
  const next = followingMonth(previous.month)
  if (month !== next || month > relativeMonth(0)) {
    throw new Error(`Следующий расчётный месяц — ${formatMonth(next)}.`)
  }
  const input = rawValue.trim().replace(',', '.')
  const value = Number(input)
  if (!/^\d+(\.\d{1,3})?$/.test(input) || !Number.isFinite(value) || value > 1e9) {
    throw new Error('Укажите показание от 0 до 1 млрд, до трёх знаков после запятой.')
  }
  if (value < previous.value) throw new Error('Новое показание ниже предыдущего.')
  const consumption = round(value - previous.value)
  const tariff = tariffFor(demo.tariffs, branch.regionCode, resource, month)
  return { branchId, resource, month, value, consumption, tariff, cost: Math.floor((Math.round(consumption * 1000) * Math.round(tariff * 100) + 500) / 1000) / 100 }
}

export default function Readings({ demo, mutate, can, busy }) {
  const { branches, meters } = demo
  const writable = can('employee', 'manager')
  const [branchId, setBranchId] = useState(branches[0].id)
  const [resource, setResource] = useState(meters.find((meter) => meter.branchId === branches[0].id).resource)
  const [month, setMonth] = useState(relativeMonth(0))
  const [value, setValue] = useState('')
  const [feedback, setFeedback] = useState(null)
  const [importing, setImporting] = useState(false)
  const [photoSource, setPhotoSource] = useState(false)
  const [recognizing, setRecognizing] = useState(false)
  const available = meters.filter((meter) => meter.branchId === branchId)
  const latest = new Map(meters.map((meter) => [`${meter.branchId}/${meter.resource}`, meter]))
  const previous = latest.get(`${branchId}/${resource}`)
  const tariff = tariffFor(demo.tariffs, branches.find((item) => item.id === branchId).regionCode, resource, month)

  function switchMeter(nextBranch, nextResource) {
    setBranchId(nextBranch)
    setResource(nextResource)
    setValue('')
    setPhotoSource(false)
    setFeedback(null)
  }
  let preview
  let validation
  if (value) {
    try {
      preview = calculateReading(demo, latest, branchId, resource, month, value)
    } catch (error) {
      validation = error.message
    }
  }

  async function save(event) {
    event.preventDefault()
    if (!preview || busy) return
    setFeedback(null)
    const saved = await mutate('/readings', { method: 'POST', body: [{ ...preview, source: photoSource ? 'Фото' : 'Вручную' }] })
    if (!saved) return
    setPhotoSource(false)
    setValue('')
    setFeedback({ text: `Показание сохранено. Стоимость: ${money(preview.cost)}.` })
  }

  async function importCsv(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    setImporting(true)
    setFeedback(null)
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
          const reading = calculateReading(demo, latest, ...cells)
          latest.set(`${reading.branchId}/${reading.resource}`, reading)
          return { ...reading, source: 'CSV' }
        } catch (error) {
          throw new Error(`Строка ${line}: ${error.message}`, { cause: error })
        }
      })
      if (!await mutate('/readings', { method: 'POST', body: imported })) return
      setFeedback({ text: `Импортировано показаний: ${imported.length}.` })
    } catch (error) {
      setFeedback({ text: error.message, error: true })
    } finally {
      setImporting(false)
    }
  }

  async function recognize(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    setRecognizing(true)
    setFeedback(null)
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('Размер фотографии должен быть до 5 МБ.')
      const body = new FormData()
      body.append('file', file)
      const result = await api(`/meters/${previous.id}/recognize`, { method: 'POST', body })
      if (result.source !== 'gigachat') throw new Error('ИИ не распознал фото. Введите показание вручную.')
      setValue(String(round(result.value)))
      setPhotoSource(true)
      setFeedback({ text: 'Проверьте распознанное значение и сохраните показание.' })
    } catch (error) {
      setFeedback({ text: error.message, error: true })
    } finally {
      setRecognizing(false)
    }
  }

  const uploaded = demo.readings.filter((reading) => reading.source !== 'Демо').toReversed()
  return <>
    <section className="panel">
      <h2>Новое показание</h2>
      {!writable && <p>Ввод показаний доступен сотруднику, менеджеру и администратору.</p>}
      <form onSubmit={save}>
        <fieldset disabled={!writable || busy || importing || recognizing}>
        <div className="controls">
          <label>Отделение<select value={branchId} onChange={(event) => {
            const id = event.target.value
            switchMeter(id, meters.find((meter) => meter.branchId === id && meter.resource === resource)?.resource ??
              meters.find((meter) => meter.branchId === id).resource)
          }}><BranchOptions branches={branches} /></select></label>
          <label>Ресурс<select value={resource} onChange={(event) => switchMeter(branchId, event.target.value)}><ResourceOptions options={available.map((meter) => meter.resource)} /></select></label>
          <label>Месяц<input type="month" required value={month} max={relativeMonth(0)} onChange={(event) => setMonth(event.target.value)} /></label>
          <label>Текущее показание<input required inputMode="decimal" value={value} onChange={(event) => { setValue(event.target.value); setPhotoSource(false) }} /></label>
          <label>Распознать по фото счётчика<input type="file" accept="image/jpeg,image/png" capture="environment" onChange={recognize} /></label>
        </div>
        {recognizing && <p role="status">Распознаём показание…</p>}
        <p>Предыдущее показание за {formatMonth(previous.month)} · <strong>{number(previous.value)} {resources[resource].unit}</strong></p>
        <p>Тариф · <strong>{tariff == null ? 'Нет тарифа' : money(tariff)} / {resources[resource].unit}</strong></p>
        {preview && <p>Расход <strong>{number(preview.consumption)} {resources[resource].unit}</strong> · Стоимость <strong>{money(preview.cost)}</strong></p>}
        {validation && <p className="error">{validation}</p>}
        <button disabled={!preview || importing}>Сохранить показание</button>
        </fieldset>
      </form>
      {feedback && <p role="status" className={feedback.error ? 'error' : 'success'}>{feedback.text}</p>}
    </section>
    <section className="panel">
      <h2>Импорт показаний</h2>
      <p className="muted">Сохраните таблицу из Excel в CSV UTF‑8 с разделителем «;». Коды ресурсов: electricity, water, heat, gas.</p>
      <div className="controls">
        <label>Файл CSV<input type="file" accept=".csv,text/csv" disabled={!writable || busy || importing || recognizing} onChange={importCsv} /></label>
        <button className="secondary" type="button" onClick={() => {
          const example = previous
          const row = `${branchId};${resource};${followingMonth(example.month)};${round(example.value + 10)}`
          const url = URL.createObjectURL(new Blob([`\uFEFFbranch_id;resource;month;value\r\n${row}\r\n`], { type: 'text/csv;charset=utf-8' }))
          const link = document.createElement('a')
          link.href = url
          link.download = 'readings-template.csv'
          link.click()
          setTimeout(() => URL.revokeObjectURL(url), 0)
        }}>Скачать шаблон</button>
      </div>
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
