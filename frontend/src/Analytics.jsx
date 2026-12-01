import { useState } from 'react'
import { BranchFilters } from './Registry.jsx'
import { ResourceOptions } from './Readings.jsx'
import { exportCsv, formatMonth, money, number, resources } from './demoData.js'

import { api } from './api.js'

function Ranked({ title, records, metric, unit }) {
  return <section className="panel">
    <h2>{title}</h2>
    {!records.length && <p className="muted">Нет данных для выбранных фильтров.</p>}
    <ol className="ranking">
      {records.map((item) => <li key={item.branch.id}>
        <span>{item.branch.name}</span><strong>{number(metric(item))} {unit}</strong>
      </li>)}
    </ol>
  </section>
}

export default function Analytics({ demo, anomalyView = false }) {
  const { branches, readings } = demo
  const periods = [...new Set(readings.map((item) => item.month))].sort()
  const [macroregion, setMacroregion] = useState('')
  const [region, setRegion] = useState('')
  const [type, setType] = useState('')
  const [month, setMonth] = useState(periods.at(-1))
  const [resource, setResource] = useState(anomalyView ? 'water' : 'electricity')
  const [rankBy, setRankBy] = useState('area')
  const [plan, setPlan] = useState(null)
  const [pending, setPending] = useState(false)
  const [percent, setPercent] = useState(10)
  const [nightHeating, setNightHeating] = useState(false)
  const [temperatureDrop, setTemperatureDrop] = useState(2)

  const visible = (branch) => (!macroregion || branch.macroregion === macroregion) &&
    (!region || branch.region === region) && (!type || branch.type === type)
  const visibleBranches = new Map(branches.filter(visible).map((branch) => [branch.id, branch]))
  const all = readings.filter((item) => visibleBranches.has(item.branchId))
  const scoped = all.filter((item) => item.month === month && item.resource === resource).map((reading) => {
    const branch = visibleBranches.get(reading.branchId)
    return { branch, reading, intensity: reading.consumption / branch.area }
  })
  const flagged = demo.alerts.filter((item) => item.month === month && item.resource === resource &&
    visibleBranches.has(item.branchId)).map((item) => ({ ...item, branch: visibleBranches.get(item.branchId) }))
  const unit = resources[resource].unit
  const cost = scoped.reduce((sum, { reading }) => sum + reading.cost, 0)
  const networkCost = all.filter((reading) => reading.month === month).reduce((sum, reading) => sum + reading.cost, 0)
  const consumption = scoped.reduce((sum, { reading }) => sum + reading.consumption, 0)
  const savings = flagged.reduce((sum, item) => sum + item.savings, 0)
  const metric = (item) => rankBy === 'area' ? item.intensity : item.reading.consumption / item.reading.visitors
  const rankUnit = `${unit}/${rankBy === 'area' ? 'м²' : 'посетителя'}`
  const ranked = scoped.filter((item) => rankBy === 'area' || item.reading.visitors > 0)
    .sort((a, b) => metric(b) - metric(a))
  const historical = periods.filter((period) => period <= month).slice(-12)
  const byPeriod = new Map(historical.map((period) => [period, { period, value: 0, cost: 0 }]))
  for (const reading of all) {
    const entry = byPeriod.get(reading.month)
    if (entry && reading.resource === resource) {
      entry.value += reading.consumption
      entry.cost += reading.cost
    }
  }
  const trend = [...byPeriod.values()]
  const maximum = Math.max(1, ...trend.map((item) => item.value))
  const scenarioCost = trend.reduce((sum, entry) => sum + entry.cost, 0)
  const temperatureScenario = nightHeating && (resource === 'heat' || resource === 'gas')
  const savingsPercent = temperatureScenario ? temperatureDrop * 2 : percent
  const planKey = `${month}/${resource}`
  const recommendation = plan?.key === planKey && flagged.some((item) => item.branchId === plan.id) ? plan : null

  async function loadPlan(branch) {
    setPending(true)
    setPlan({ key: planKey, id: branch.id, name: branch.name })
    try {
      const data = await api(`/branches/${encodeURIComponent(branch.branchId)}/recommendation?period=${month}&resource=${resource}`)
      if (data.detail) throw new Error(data.detail)
      setPlan({ key: planKey, id: branch.id, name: branch.name, data })
    } catch (error) {
      setPlan({ key: planKey, id: branch.id, name: branch.name, error: error.message })
    } finally {
      setPending(false)
    }
  }

  return <>
    <section className="panel controls">
      <BranchFilters {...{ branches, region, setRegion, type, setType, macroregion, setMacroregion }} />
      <label>Месяц<select value={month} onChange={(event) => setMonth(event.target.value)}>
        {periods.toReversed().map((period) => <option value={period} key={period}>{formatMonth(period)}</option>)}
      </select></label>
      <label>Ресурс<select value={resource} onChange={(event) => setResource(event.target.value)}><ResourceOptions /></select></label>
    </section>
    {!anomalyView ? <>
      <div className="metrics">
        {[
          ['Затраты за месяц по всем ресурсам', money(networkCost)], ['Потребление', `${number(consumption)} ${unit}`],
          ['Аномалии', flagged.length], ['Потенциал экономии', money(savings)],
        ].map(([label, value]) => <section key={label} className="panel metric"><h2>{label}</h2><strong>{value}</strong></section>)}
      </div>
      <section className="panel">
        <h2>Потребление по месяцам · {unit}</h2>
        <ul className="chart">
          {trend.map(({ period, value }) => <li key={period}>
            <span>{formatMonth(period)}</span>
            <meter aria-label={formatMonth(period)} value={value} min={0} max={maximum} />
            <strong>{number(value)}</strong>
          </li>)}
        </ul>
      </section>
      <section className="panel">
        <label>Сравнивать расход
          <select value={rankBy} onChange={(event) => setRankBy(event.target.value)}>
            <option value="area">На 1 м²</option><option value="visitors">На посетителя</option>
          </select>
        </label>
      </section>
      <div className="two-columns">
        <Ranked title="Наибольший расход" records={ranked.slice(0, 5)} {...{ metric }} unit={rankUnit} />
        <Ranked title="Наименьший расход" records={ranked.toReversed().slice(0, 5)} {...{ metric }} unit={rankUnit} />
      </div>
    </> : <>
      <section className="panel">
        <div className="section-head">
          <h2>Выявленные перерасходы</h2>
          <button type="button" className="secondary" disabled={!flagged.length} onClick={() => exportCsv('alerts.csv', [
            ['Индекс', 'Месяц', 'Ресурс', 'Отклонение, %', 'Перерасход, ₽'],
            ...flagged.map((item) => [item.branchId, month, resources[resource].label, item.above, item.savings]),
          ])}>Скачать CSV</button>
        </div>
        <p className="muted">Расход на 1 м² более чем на 20% выше среднего у других отделений того же типа и региона. Для сравнения нужны минимум два аналога.</p>
        {flagged.length ? <div className="table-scroll"><table>
          <thead><tr><th>Отделение</th><th>Ожидалось</th><th>Отклонение</th><th>Избыток затрат</th><th>Действие</th></tr></thead>
          <tbody>{flagged.map(({ branch, above, savings, expected }) => <tr key={branch.id}>
            <td>{branch.name}</td><td>{number(expected)} {unit}</td><td><span className="badge danger">+{number(above)}%</span></td>
            <td>{money(savings)}</td><td><button className="secondary" disabled={pending} onClick={() => loadPlan(branch)} aria-busy={pending && plan?.id === branch.id}>{pending && plan?.id === branch.id ? 'Генерируем…' : 'Сгенерировать план экономии'}</button></td>
          </tr>)}</tbody>
        </table></div> : <p>По выбранным фильтрам перерасходы не выявлены.</p>}
      </section>
      {recommendation && <section className="panel" aria-live="polite">
        <h2>План экономии · {recommendation.name}</h2>
        {pending && <p>Готовим рекомендацию…</p>}
        {recommendation.error && <p className="error">{recommendation.error}</p>}
        {recommendation.data && <>
          <p className="muted">{recommendation.data.source === 'gigachat' ? 'Рекомендация GigaChat' : 'Расчёт по правилам'}</p>
          <p>{recommendation.data.reason}</p>
          <p>{recommendation.data.action}</p>
          {recommendation.data.source === 'fallback' && <p className="muted">Оценка предполагает устранение половины перерасхода и бюджет на четыре месяца такой экономии.</p>}
          <dl className="facts">
            <div><dt>Ориентир затрат</dt><dd>{money(recommendation.data.estimated_cost_rub)}</dd></div>
            <div><dt>Целевая экономия в месяц</dt><dd>{money(recommendation.data.monthly_savings_rub)}</dd></div>
            <div><dt>Простая окупаемость</dt><dd>{recommendation.data.payback_months == null ? '—' : `${recommendation.data.payback_months} мес.`}</dd></div>
          </dl>
        </>}
      </section>}
      <section className="panel">
        <h2>Сценарий снижения расхода</h2>
        {(resource === 'heat' || resource === 'gas') && <label className="check">
          <input type="checkbox" checked={nightHeating} onChange={(event) => setNightHeating(event.target.checked)} />
          Снижение температуры отопления ночью
        </label>}
        {temperatureScenario ? <>
          <label>Снижение температуры · {temperatureDrop} °C
            <input type="range" min="0" max="5" value={temperatureDrop} onChange={(event) => setTemperatureDrop(Number(event.target.value))} />
          </label>
          <p className="muted">Для оценки принято снижение расхода на 2% на каждый градус. Фактический эффект зависит от объекта и режима работы.</p>
        </> : <label>Снижение потребления · {percent}%
          <input type="range" min="0" max="30" value={percent} onChange={(event) => setPercent(Number(event.target.value))} />
        </label>}
        <p>Оценка за последние {historical.length} мес. по тарифам этих месяцев · <strong>{money(scenarioCost * savingsPercent / 100)}</strong></p>
        <p>Экономия при текущих тарифах периода · <strong>{money(cost * savingsPercent / 100)} за выбранный месяц</strong></p>
      </section>
    </>}
  </>
}
