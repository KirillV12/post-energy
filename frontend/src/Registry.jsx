import { useState } from 'react'
import { branches, branchTypes, exportCsv, formatMonth, number, resources } from './demoData.js'

const regions = [...new Set(branches.map((branch) => branch.region))]

export function BranchFilters({ region, setRegion, type, setType }) {
  return <>
    <label>Регион
      <select value={region} onChange={(event) => setRegion(event.target.value)}>
        <option value="">Все регионы</option>
        {regions.map((item) => <option key={item}>{item}</option>)}
      </select>
    </label>
    <label>Тип отделения
      <select value={type} onChange={(event) => setType(event.target.value)}>
        <option value="">Все типы</option>
        {branchTypes.map((item) => <option key={item}>{item}</option>)}
      </select>
    </label>
  </>
}

function BranchCard({ branch, demo, updateDemo, close }) {
  const history = demo.readings.filter((reading) => reading.branchId === branch.id)
    .sort((a, b) => b.month.localeCompare(a.month))
  const equipment = demo.branchEquipment[branch.id] ?? branch.equipment

  function setField(id, value) {
    updateDemo((current) => ({
      ...current,
      fieldValues: {
        ...current.fieldValues,
        [branch.id]: { ...current.fieldValues[branch.id], [id]: value },
      },
    }))
  }

  function toggleEquipment(item, checked) {
    updateDemo((current) => ({
      ...current,
      branchEquipment: {
        ...current.branchEquipment,
        [branch.id]: checked ? [...equipment, item] : equipment.filter((entry) => entry !== item),
      },
    }))
  }

  return (
    <section className="panel" aria-labelledby="branch-card">
      <header className="section-head">
        <h2 id="branch-card">{branch.name}</h2>
        <button type="button" className="secondary" onClick={close}>Закрыть карточку</button>
      </header>
      <dl className="facts">
        {Object.entries({
          Адрес: `${branch.city}, ${branch.address}`, Регион: branch.region, Тип: branch.type,
          Площадь: `${branch.area} м²`, Этажей: branch.floors, График: branch.hours,
          Ответственный: branch.contact,
        }).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <h3>Оборудование</h3>
      <div className="controls">
        {demo.equipmentTypes.map((item) => (
          <label className="check" key={item}>
            <input type="checkbox" checked={equipment.includes(item)}
              onChange={(event) => toggleEquipment(item, event.target.checked)} />
            {item}
          </label>
        ))}
      </div>
      {!!demo.fields.length && <>
        <h3>Дополнительные параметры</h3>
        <div className="controls">
          {demo.fields.map((field) => {
            const value = demo.fieldValues[branch.id]?.[field.id]
            return field.type === 'checkbox'
              ? <label className="check" key={field.id}>
                <input type="checkbox" checked={value ?? false}
                  onChange={(event) => setField(field.id, event.target.checked)} />{field.label}
              </label>
              : <label key={field.id}>{field.label}
                <input type={field.type} value={value ?? ''} step={field.type === 'number' ? 'any' : undefined}
                  onChange={(event) => setField(field.id, event.target.value)} />
              </label>
          })}
        </div>
      </>}
      <details>
        <summary>История счётчиков · {history.length} записей</summary>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Месяц</th><th>Ресурс</th><th>Показание</th><th>Расход</th></tr></thead>
            <tbody>{history.map((reading) => (
              <tr key={`${reading.month}/${reading.resource}`}>
                <td>{formatMonth(reading.month)}</td><td>{resources[reading.resource].label}</td>
                <td>{number(reading.value)}</td><td>{number(reading.consumption)} {resources[reading.resource].unit}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </details>
    </section>
  )
}

export default function Registry({ demo, updateDemo }) {
  const [query, setQuery] = useState('')
  const [region, setRegion] = useState('')
  const [type, setType] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const normalized = query.trim().toLowerCase()
  const visible = branches.filter((branch) =>
    (!region || branch.region === region) && (!type || branch.type === type) &&
    [branch.name, branch.city, branch.address].some((value) => value.toLowerCase().includes(normalized)),
  )
  const selected = branches.find((branch) => branch.id === selectedId)

  function download() {
    exportCsv('branches.csv', [
      ['Индекс', 'Отделение', 'Город', 'Регион', 'Тип', 'Площадь, м²'],
      ...visible.map(({ id, name, city, region, type, area }) => [id, name, city, region, type, area]),
    ])
  }

  return <>
    <section className="panel">
      <div className="controls">
        <label>Поиск отделений
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
            placeholder="Индекс, название или адрес" />
        </label>
        <BranchFilters {...{ region, setRegion, type, setType }} />
        <button type="button" className="secondary" disabled={!visible.length} onClick={download}>Скачать CSV</button>
      </div>
      <p className="muted" role="status">Найдено отделений: {visible.length} из {branches.length}</p>
      {visible.length ? <div className="table-scroll">
        <table>
          <thead><tr><th>Индекс</th><th>Отделение</th><th>Регион</th><th>Тип</th><th>Площадь, м²</th></tr></thead>
          <tbody>{visible.map((branch) => (
            <tr key={branch.id}>
              <td>{branch.id}</td>
              <td><button className="text-button" type="button" onClick={() => setSelectedId(branch.id)}>{branch.name}</button></td>
              <td>{branch.region}</td><td>{branch.type}</td><td>{branch.area}</td>
            </tr>
          ))}</tbody>
        </table>
      </div> : <p>Отделения не найдены.</p>}
    </section>
    {selected && <BranchCard branch={selected} {...{ demo, updateDemo }} close={() => setSelectedId('')} />}
  </>
}
