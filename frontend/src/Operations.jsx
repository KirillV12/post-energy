import { useState } from 'react'
import { BranchOptions } from './Readings.jsx'
import { branches, money, number, resources } from './demoData.js'

const statuses = ['План', 'В работе', 'Выполнено']
const fieldTypes = { text: 'Текст', number: 'Число', date: 'Дата', checkbox: 'Да / нет' }
const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' })
function daysUntil(due) {
  const date = new Date()
  return (Date.parse(due) - Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())) / 86_400_000
}

export function WorkLog({ demo, updateDemo }) {
  function addTask(event) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const title = fields.get('title').trim()
    if (!title) return
    const task = { id: crypto.randomUUID(), title, branchId: fields.get('branch'), due: fields.get('due'), status: statuses[0] }
    updateDemo((current) => ({ ...current, tasks: [...current.tasks, task] }))
    form.reset()
  }

  function changeStatus(id, status) {
    updateDemo((current) => ({
      ...current, tasks: current.tasks.map((item) => item.id === id ? { ...item, status } : item),
    }))
  }

  return <>
    <section className="panel">
      <h2>Запланировать работу</h2>
      <form className="controls" onSubmit={addTask}>
        <label>Работа<input name="title" required maxLength={100} placeholder="Например, поверка счётчика" /></label>
        <label>Отделение<select name="branch"><BranchOptions /></select></label>
        <label>Срок<input name="due" type="date" required /></label>
        <button>Добавить задачу</button>
      </form>
    </section>
    <div className="kanban">
      {statuses.map((status) => {
        const tasks = demo.tasks.filter((item) => item.status === status).sort((a, b) => a.due.localeCompare(b.due))
        return <section className="panel" key={status}>
          <h2>{status} <span className="badge">{tasks.length}</span></h2>
          {!tasks.length && <p className="muted">Задач нет.</p>}
          {tasks.map((item) => {
            const days = daysUntil(item.due)
            return <article className="task" key={item.id}>
              <h3>{item.title}</h3>
              <p>{branches.find((branch) => branch.id === item.branchId).name}</p>
              <p>До {dateFormat.format(new Date(`${item.due}T12:00:00`))}</p>
              {status !== statuses[2] && days <= 5 && <p className="error">{days < 0 ? 'Срок истёк' : days === 0 ? 'Срок сегодня' : `Осталось дней: ${days}`}</p>}
              <label>Статус<select value={item.status} onChange={(event) => changeStatus(item.id, event.target.value)}>
                {statuses.map((option) => <option key={option}>{option}</option>)}
              </select></label>
            </article>
          })}
        </section>
      })}
    </div>
  </>
}

export function Dictionaries({ demo, updateDemo }) {
  const [notice, setNotice] = useState('')

  function addField(event) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const label = values.get('label').trim()
    if (!label || demo.fields.some((item) => item.label.toLowerCase() === label.toLowerCase())) {
      setNotice('Укажите новое название поля.')
      return
    }
    const field = { id: crypto.randomUUID(), label, type: values.get('type') }
    updateDemo((current) => ({ ...current, fields: [...current.fields, field] }))
    setNotice(`Поле «${label}» доступно во всех карточках.`)
    form.reset()
  }

  function addEquipment(event) {
    event.preventDefault()
    const form = event.currentTarget
    const name = new FormData(form).get('name').trim()
    if (!name || demo.equipmentTypes.some((item) => item.toLowerCase() === name.toLowerCase())) {
      setNotice('Укажите новое название оборудования.')
      return
    }
    updateDemo((current) => ({ ...current, equipmentTypes: [...current.equipmentTypes, name] }))
    setNotice(`«${name}» доступно для выбора в карточке отделения.`)
    form.reset()
  }

  function saveTariff(event) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const resource = values.get('resource')
    const rate = Number(values.get('rate'))
    updateDemo((current) => ({ ...current, tariffs: { ...current.tariffs, [resource]: rate } }))
    setNotice(`Новый тариф: ${money(rate)} / ${resources[resource].unit}.`)
    form.reset()
  }

  return <>
    {notice && <p className="panel" role="status">{notice}</p>}
    <div className="two-columns">
      <section className="panel">
        <h2>Поля карточки</h2>
        <form className="controls" onSubmit={addField}>
          <label>Название поля<input name="label" required maxLength={50} /></label>
          <label>Тип поля<select name="type">
            {Object.entries(fieldTypes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          <button>Добавить поле</button>
        </form>
        {demo.fields.length > 0 && <ul>{demo.fields.map((field) => <li key={field.id}>{field.label} · {fieldTypes[field.type]}</li>)}</ul>}
      </section>
      <section className="panel">
        <h2>Типы оборудования</h2>
        <form className="controls" onSubmit={addEquipment}>
          <label>Название оборудования<input name="name" required maxLength={65} /></label>
          <button>Добавить тип</button>
        </form>
        <ul>{demo.equipmentTypes.map((name) => <li key={name}>{name}</li>)}</ul>
      </section>
    </div>
    <section className="panel">
      <h2>Тарифы</h2>
      <p className="muted">Изменения применяются к новым показаниям. В истории остаётся тариф на момент записи.</p>
      <dl className="facts">{Object.entries(resources).map(([id, resource]) => (
        <div key={id}><dt>{resource.label}</dt><dd>{number(demo.tariffs[id])} ₽ / {resource.unit}</dd></div>
      ))}</dl>
      <form className="controls" onSubmit={saveTariff}>
        <label>Ресурс<select name="resource">
          {Object.entries(resources).map(([id, resource]) => <option key={id} value={id}>{resource.label}</option>)}
        </select></label>
        <label>Новый тариф, ₽<input name="rate" type="number" required min="0" max="1000000" step="0.01" /></label>
        <button>Сохранить тариф</button>
      </form>
    </section>
  </>
}
