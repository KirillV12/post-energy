import { useState } from 'react'
import { BranchFilters } from './Registry.jsx'
import { ResourceOptions } from './Readings.jsx'
import { branches, formatMonth, money, number, relativeMonth, resources } from './demoData.js'

function monthlyRecords(readings, month, resource) {
  const byBranch = new Map(readings.filter((item) => item.month === month && item.resource === resource)
    .map((item) => [item.branchId, item]))
  return branches.flatMap((branch) => {
    const reading = byBranch.get(branch.id)
    return reading ? [{ branch, reading, intensity: reading.consumption / branch.area }] : []
  })
}

function anomalies(records) {
  return records.flatMap((record) => {
    const peers = records.filter((candidate) =>
      candidate.branch.id !== record.branch.id && candidate.branch.region === record.branch.region &&
      candidate.branch.type === record.branch.type,
    )
    if (!peers.length) return []
    const average = peers.reduce((sum, peer) => sum + peer.intensity, 0) / peers.length
    if (average <= 0 || record.intensity <= average * 1.2) return []
    const excess = (record.intensity - average) * record.branch.area
    return [{ ...record, above: (record.intensity / average - 1) * 100, savings: excess * record.reading.tariff }]
  }).sort((a, b) => b.savings - a.savings)
}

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
  const [region, setRegion] = useState('')
  const [type, setType] = useState('')
  const [month, setMonth] = useState(relativeMonth(-1))
  const [resource, setResource] = useState('electricity')
  const [rankBy, setRankBy] = useState('area')
  const [selected, setSelected] = useState('')
  const [percent, setPercent] = useState(10)

  const periods = [...new Set(demo.readings.map((item) => item.month))].sort()
  const visible = (branch) => (!region || branch.region === region) && (!type || branch.type === type)
  const records = monthlyRecords(demo.readings, month, resource)
  const scoped = records.filter(({ branch }) => visible(branch))
  const flagged = anomalies(records).filter(({ branch }) => visible(branch))
  const recommendation = flagged.find(({ branch }) => branch.id === selected)
  const unit = resources[resource].unit
  const cost = scoped.reduce((sum, { reading }) => sum + reading.cost, 0)
  const consumption = scoped.reduce((sum, { reading }) => sum + reading.consumption, 0)
  const savings = flagged.reduce((sum, item) => sum + item.savings, 0)
  const metric = (item) => rankBy === 'area' ? item.intensity : item.reading.consumption / item.branch.visitors
  const rankUnit = `${unit}/${rankBy === 'area' ? 'м²' : 'посетителя'}`
  const ranked = scoped.filter((item) => rankBy === 'area' || item.branch.visitors > 0)
    .sort((a, b) => metric(b) - metric(a))
  const trend = periods.filter((period) => period <= month).slice(-12).map((period) => ({
    period,
    value: monthlyRecords(demo.readings, period, resource).filter(({ branch }) => visible(branch))
      .reduce((sum, { reading }) => sum + reading.consumption, 0),
  }))
  const maximum = Math.max(1, ...trend.map((item) => item.value))

  return <>
    <section className="panel controls">
      <BranchFilters {...{ region, setRegion, type, setType }} />
      <label>Месяц<select value={month} onChange={(event) => setMonth(event.target.value)}>
        {periods.toReversed().map((period) => <option value={period} key={period}>{formatMonth(period)}</option>)}
      </select></label>
      <label>Ресурс<select value={resource} onChange={(event) => setResource(event.target.value)}><ResourceOptions /></select></label>
    </section>
    {!anomalyView ? <>
      <div className="metrics">
        {[
          ['Затраты за месяц', money(cost)], ['Потребление', `${number(consumption)} ${unit}`],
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
        <h2>Выявленные перерасходы</h2>
        <p className="muted">Расход на 1 м² более чем на 20% выше среднего у других отделений того же типа и региона.</p>
        {flagged.length ? <div className="table-scroll"><table>
          <thead><tr><th>Отделение</th><th>Отклонение</th><th>Избыток затрат</th><th>Действие</th></tr></thead>
          <tbody>{flagged.map(({ branch, above, savings }) => <tr key={branch.id}>
            <td>{branch.name}</td><td><span className="badge danger">+{number(Math.round(above))}%</span></td>
            <td>{money(savings)}</td><td><button className="secondary" onClick={() => setSelected(branch.id)}>Показать план экономии</button></td>
          </tr>)}</tbody>
        </table></div> : <p>По выбранным фильтрам перерасходы не выявлены.</p>}
      </section>
      {recommendation && <section className="panel" aria-live="polite">
        <h2>План экономии · {recommendation.branch.name}</h2>
        <p className="muted">Демонстрационная оценка по правилу сравнения отделений.</p>
        <p>{({
          electricity: 'Проверьте ночную нагрузку. Настройте расписание вывески и освещения.',
          water: 'Сверьте ночные показания. Проверьте сантехнику и соединения на утечки.',
          heat: 'Проверьте температуру ночью и настройте расписание отопления.',
          gas: 'Проверьте график работы газового оборудования и закажите осмотр.',
        })[resource]}</p>
        <dl className="facts">
          <div><dt>Ориентир затрат</dt><dd>{money(recommendation.savings * 2)}</dd></div>
          <div><dt>Целевая экономия в месяц</dt><dd>{money(recommendation.savings * 0.5)}</dd></div>
          <div><dt>Простая окупаемость</dt><dd>4 мес.</dd></div>
        </dl>
      </section>}
      <section className="panel">
        <h2>Сценарий снижения расхода</h2>
        <label>Снижение потребления · {percent}%
          <input type="range" min="0" max="30" value={percent} onChange={(event) => setPercent(Number(event.target.value))} />
        </label>
        <p>Экономия при текущих тарифах периода · <strong>{money(cost * percent / 100)} за выбранный месяц</strong></p>
      </section>
    </>}
  </>
}
