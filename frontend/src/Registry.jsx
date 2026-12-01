import { useState } from 'react'
import { formatMonth, number, resources } from './demoData.js'
import branchPhoto from './assets/branch-example.jpg'
import ExportButtons from './ExportButtons.jsx'


export function BranchFilters({ branches, region, setRegion, type, setType, macroregion, setMacroregion }) {
  const regions = [...new Set(branches.map((branch) => branch.region))]
  const branchTypes = [...new Set(branches.map((branch) => branch.type))]
  const macroregions = [...new Set(branches.map((branch) => branch.macroregion))]
  return <>
    <label>Макрорегион
      <select value={macroregion} onChange={(event) => setMacroregion(event.target.value)}>
        <option value="">Все макрорегионы</option>
        {macroregions.map((item) => <option key={item}>{item}</option>)}
      </select>
    </label>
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

function BranchCard({ branch, demo, mutate, can, busy, close }) {
  const history = demo.readings.filter((reading) => reading.branchId === branch.id)
    .sort((a, b) => b.month.localeCompare(a.month))
  const equipment = branch.equipment
  const meters = demo.meters.filter((meter) => meter.branchId === branch.id)

  function setField(id, value) {
    return mutate(`/branches/${branch.id}/fields/${id}`, { method: 'PUT', body: { value } })
  }

  function toggleEquipment(item, checked) {
    mutate(`/branches/${branch.id}/equipment`, {
      method: 'PUT', body: checked ? [...equipment, item] : equipment.filter((entry) => entry !== item),
    })
  }

  return (
    <section className="panel" aria-labelledby="branch-card">
      <header className="section-head">
        <h2 id="branch-card">{branch.name}</h2>
        <button type="button" className="secondary" onClick={close}>Закрыть карточку</button>
      </header>
      <figure className="branch-photo">
        <img src={branchPhoto} alt="Пример входа в почтовое отделение" width="900" height="600" loading="lazy" />
        <figcaption>Типовой фасад · иллюстрация</figcaption>
      </figure>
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
            <input type="checkbox" disabled={busy || !can('manager', 'operations')} checked={equipment.includes(item)}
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
                <input type="checkbox" disabled={busy || !can('manager')} checked={value ?? false}
                  onChange={(event) => setField(field.id, event.target.checked)} />{field.label}
              </label>
              : <label key={field.id}>{field.label}
                <input key={String(value)} type={field.type} defaultValue={value ?? ''} step={field.type === 'number' ? 'any' : undefined}
                  disabled={busy || !can('manager')} onBlur={async (event) => {
                    const input = event.currentTarget
                    if (input.value !== String(value ?? '') && !await setField(field.id, input.value)) {
                      input.value = value ?? ''
                    }
                  }} />
              </label>
          })}
        </div>
      </>}
      <details>
        <summary>Схема размещения счётчиков</summary>
        <p className="muted">Типовая схема отделения</p>
        <div className="floor-plan">
          <section><h4>Зал обслуживания</h4><p>Вход и клиентская зона</p></section>
          <section><h4>Техническая зона</h4>
            {meters.map((meter) => <details key={meter.id}>
              <summary>{resources[meter.resource].label}</summary>
              <p>Счётчик {meter.id}. Поверка до {meter.verificationDue}.</p>
            </details>)}
          </section>
        </div>
      </details>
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

export default function Registry({ demo, mutate, can, busy }) {
  const { branches } = demo
  const [query, setQuery] = useState('')
  const [macroregion, setMacroregion] = useState('')
  const [region, setRegion] = useState('')
  const [type, setType] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [page, setPage] = useState(0)
  const normalized = query.trim().toLowerCase()
  const visible = branches.filter((branch) =>
    (!macroregion || branch.macroregion === macroregion) && (!region || branch.region === region) && (!type || branch.type === type) &&
    [branch.name, branch.city, branch.address].some((value) => value.toLowerCase().includes(normalized)),
  )
  const selected = branches.find((branch) => branch.id === selectedId)
  const pageSize = 15
  const totalPages = Math.max(1, Math.ceil(visible.length / pageSize))

  function changeFilter(setter) {
    return (value) => {
      setter(value)
      setPage(0)
      setSelectedId('')
    }
  }

  function exportRows() {
    return [
      ['Индекс', 'Отделение', 'Город', 'Регион', 'Тип', 'Площадь, м²'],
      ...visible.map(({ id, name, city, region, type, area }) => [id, name, city, region, type, area]),
    ]
  }

  return <>
    <section className="panel">
      <div className="controls">
        <label>Поиск отделений
          <input type="search" value={query} onChange={(event) => changeFilter(setQuery)(event.target.value)}
            placeholder="Индекс, название или адрес" />
        </label>
        <BranchFilters {...{ branches, region, type, macroregion }} setRegion={changeFilter(setRegion)}
          setType={changeFilter(setType)} setMacroregion={changeFilter(setMacroregion)} />
        <ExportButtons name="branches" rows={exportRows} disabled={!visible.length} />
      </div>
      <p className="muted" role="status">Найдено отделений: {visible.length} из {branches.length}</p>
      {visible.length ? <div className="table-scroll">
        <table>
          <thead><tr><th>Индекс</th><th>Отделение</th><th>Регион</th><th>Тип</th><th>Площадь, м²</th></tr></thead>
          <tbody>{visible.slice(page * pageSize, (page + 1) * pageSize).map((branch) => (
            <tr key={branch.id}>
              <td>{branch.id}</td>
              <td><button className="text-button" type="button" onClick={() => setSelectedId(branch.id)}>{branch.name}</button></td>
              <td>{branch.region}</td><td>{branch.type}</td><td>{branch.area}</td>
            </tr>
          ))}</tbody>
        </table>
      </div> : <p>Отделения не найдены.</p>}
      {totalPages > 1 && <div className="section-head">
        <button type="button" className="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Назад</button>
        <span>Страница {page + 1} из {totalPages}</span>
        <button type="button" className="secondary" disabled={page + 1 >= totalPages} onClick={() => setPage(page + 1)}>Далее</button>
      </div>}
    </section>
    {selected && <BranchCard branch={selected} {...{ demo, mutate, can, busy }} close={() => setSelectedId('')} />}
  </>
}
