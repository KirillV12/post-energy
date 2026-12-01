import { useState } from 'react'
import { BranchOptions } from './Readings.jsx'
import { formatMonth, money, number, relativeMonth, resources } from './demoData.js'

const statuses = ['План', 'В работе', 'Выполнено']
const fieldTypes = { text: 'Текст', number: 'Число', date: 'Дата', checkbox: 'Да / нет' }
const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' })
function daysUntil(due) {
  const date = new Date()
  return (Date.parse(due) - Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())) / 86_400_000
}

export function WorkLog({ demo, mutate, can, busy }) {
  const { branches, meters } = demo
  const [branch, setBranch] = useState(branches[0].id)
  const [filter, setFilter] = useState('')
  const [urgent, setUrgent] = useState(false)
  const [calendar, showCalendar] = useState(false)
  const [month, setMonth] = useState(relativeMonth(0))
  const [day, selectDay] = useState('')
  const writable = can('operations', 'manager')
  const visible = demo.tasks.filter((task) => (!filter || filter === task.branchId) &&
    (!urgent || (task.status !== statuses[2] && daysUntil(task.due) <= 5)))

  const [year, monthNumber] = month.split('-').map(Number)
  const firstDay = (new Date(year, monthNumber - 1, 1).getDay() + 6) % 7
  const days = new Date(year, monthNumber, 0).getDate()
  const byDay = new Map()
  for (const task of visible) {
    if (task.due.startsWith(month + '-')) byDay.set(task.due, (byDay.get(task.due) ?? 0) + 1)
  }

  async function addTask(event) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const body = Object.fromEntries(fields)
    if (await mutate('/tasks', { method: 'POST', body })) form.reset()
  }

  function changeStatus(id, status) {
    mutate(`/tasks/${id}`, { method: 'PATCH', body: { status } })
  }

  return <>
    <section className="panel">
      <h2>Запланировать работу</h2>
      <form onSubmit={addTask}>
        <fieldset className="controls" disabled={busy || !writable}>
        <label>Работа<input name="title" required maxLength={100} placeholder="Например, поверка счётчика" /></label>
        <label>Отделение<select value={branch} onChange={(event) => setBranch(event.target.value)}><BranchOptions branches={branches} /></select></label>
        <label>Счётчик<select key={branch} name="meterId">
          {meters.filter((meter) => meter.branchId === branch).map((meter) => (
            <option key={meter.id} value={meter.id}>{resources[meter.resource].label} · {meter.id}</option>
          ))}
        </select></label>
        <label>Срок<input name="due" type="date" required /></label>
        <button>Добавить задачу</button>
        </fieldset>
      </form>
    </section>
    <section className="panel controls" aria-label="Фильтры журнала">
      <label>Отделение<select value={filter} onChange={(event) => setFilter(event.target.value)}>
        <option value="">Все отделения</option>
        <BranchOptions branches={branches} />
      </select></label>
      <label className="check"><input type="checkbox" checked={urgent} onChange={(event) => setUrgent(event.target.checked)} />
        Только просроченные и на ближайшие 5 дней
      </label>
    </section>
    <section className="panel">
      <div className="section-head">
        <h2>{calendar ? 'Календарь работ' : 'Доска работ'}</h2>
        <button type="button" className="secondary" onClick={() => { showCalendar(!calendar); selectDay('') }}>
          {calendar ? 'Показать доску' : 'Показать календарь'}
        </button>
      </div>
      {calendar && <>
        <label>Месяц<input type="month" value={month} onChange={(event) => {
          if (event.target.value) { setMonth(event.target.value); selectDay('') }
        }} /></label>
        <div className="task-calendar" role="group" aria-label={formatMonth(month)}>
          {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((name) => <strong key={name}>{name}</strong>)}
          {Array.from({ length: firstDay }, (_, index) => <span key={`blank-${index}`} />)}
          {Array.from({ length: days }, (_, index) => {
            const date = `${month}-${String(index + 1).padStart(2, '0')}`
            const count = byDay.get(date) ?? 0
            return <button type="button" key={date} className={count ? '' : 'secondary'} aria-pressed={day === date}
              aria-label={`${date}, задач: ${count}`} onClick={() => selectDay(day === date ? '' : date)}>
              {index + 1}{count > 0 && <small>{count}</small>}
            </button>
          })}
        </div>
        {day && <p>Показаны работы на {dateFormat.format(new Date(`${day}T12:00:00`))}.</p>}
      </>}
    </section>
    <div className="kanban">
      {statuses.map((status) => {
        const tasks = visible.filter((item) => item.status === status && (!calendar || (day ? item.due === day : item.due.startsWith(month))))
        return <section className="panel" key={status}>
          <h2>{status} <span className="badge">{tasks.length}</span></h2>
          {!tasks.length && <p className="muted">Задач нет.</p>}
          {tasks.map((item) => {
            const days = daysUntil(item.due)
            return <article className="task" key={item.id}>
              <h3>{item.title}</h3>
              <p>{branches.find((branch) => branch.id === item.branchId).name} · {resources[item.resource].label}</p>
              <p>До {dateFormat.format(new Date(`${item.due}T12:00:00`))}</p>
              {status !== statuses[2] && days <= 5 && <p className="error">{days < 0 ? 'Срок истёк' : days === 0 ? 'Срок сегодня' : `Осталось дней: ${days}`}</p>}
              <label>Статус<select disabled={busy || !writable} value={item.status} onChange={(event) => changeStatus(item.id, event.target.value)}>
                {statuses.map((option) => <option key={option}>{option}</option>)}
              </select></label>
            </article>
          })}
        </section>
      })}
    </div>
  </>
}

export function Dictionaries({ demo, mutate, can, busy }) {
  const [notice, setNotice] = useState('')
  const regions = [...new Map(demo.branches.map((branch) => [branch.regionCode, branch.region]))]
  const [regionCode, setRegionCode] = useState(regions[0][0])
  const disabled = busy || !can()

  function submit(path, message, transform = (body) => body) {
    return async (event) => {
      event.preventDefault()
      const form = event.currentTarget
      setNotice('')
      const body = transform(Object.fromEntries(new FormData(form)))
      if (await mutate(path, { method: 'POST', body })) {
        setNotice(message(body))
        form.reset()
      }
    }
  }

  return <>
    {notice && <p className="panel" role="status">{notice}</p>}
    <div className="two-columns">
      <section className="panel">
        <h2>Поля карточки</h2>
        <form onSubmit={submit('/fields', ({ label }) => `Поле «${label}» доступно во всех карточках.`)}>
          <fieldset className="controls" disabled={disabled}>
          <label>Название поля<input name="label" required maxLength={50} /></label>
          <label>Тип поля<select name="type">
            {Object.entries(fieldTypes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          <button>Добавить поле</button>
          </fieldset>
        </form>
        {demo.fields.length > 0 && <ul>{demo.fields.map((field) => <li key={field.id}>{field.label} · {fieldTypes[field.type]}</li>)}</ul>}
      </section>
      <section className="panel">
        <h2>Типы оборудования</h2>
        <form onSubmit={submit('/equipment', ({ name }) => `«${name}» доступно в карточке отделения.`)}>
          <fieldset className="controls" disabled={disabled}>
          <label>Название оборудования<input name="name" required maxLength={65} /></label>
          <button>Добавить тип</button>
          </fieldset>
        </form>
        <ul>{demo.equipmentTypes.map((name) => <li key={name}>{name}</li>)}</ul>
      </section>
    </div>
    <section className="panel">
      <h2>Тарифы</h2>
      <p className="muted">Тариф применяется с выбранного месяца. Стоимость сохранённых показаний не меняется.</p>
      <form onSubmit={submit('/tariffs', ({ rate }) => `Тариф сохранён: ${money(rate)}.`, (body) => ({ ...body, regionCode }))}>
        <fieldset className="controls" disabled={disabled}>
        <label>Регион<select value={regionCode} onChange={(event) => setRegionCode(event.target.value)}>
          {regions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label>Действует с<input name="month" type="month" required min={relativeMonth(0)} defaultValue={relativeMonth(0)} /></label>
        <label>Ресурс<select name="resource">
          {Object.entries(resources).map(([id, resource]) => <option key={id} value={id}>{resource.label}</option>)}
        </select></label>
        <label>Новый тариф, ₽<input name="rate" type="number" required min="0.01" max="1000000" step="0.01" /></label>
        <button>Сохранить тариф</button>
        </fieldset>
      </form>
      <div className="table-scroll"><table>
        <thead><tr><th>Ресурс</th><th>Действует с</th><th>Ставка</th></tr></thead>
        <tbody>{demo.tariffs.filter((item) => item.regionCode === regionCode).map((item) => (
          <tr key={`${item.resource}/${item.start}`}><td>{resources[item.resource].label}</td>
            <td>{item.start}</td><td>{number(item.rate)} ₽ / {resources[item.resource].unit}</td></tr>
        ))}</tbody>
      </table></div>
    </section>
  </>
}
