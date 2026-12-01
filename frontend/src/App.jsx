import { useEffect, useState } from 'react'
import Analytics from './Analytics.jsx'
import { Dictionaries, WorkLog } from './Operations.jsx'
import Readings from './Readings.jsx'
import Registry from './Registry.jsx'
import { api } from './api.js'

const roles = {
  employee: 'Сотрудник отделения',
  manager: 'Региональный менеджер',
  operations: 'Служба эксплуатации',
  admin: 'Администратор',
  auditor: 'Аудитор · просмотр',
}
const screens = {
  dashboard: { nav: 'Обзор сети', title: 'Обзор сети', Component: Analytics },
  registry: { nav: 'Отделения', title: 'Реестр почтовых отделений', Component: Registry },
  readings: { nav: 'Учёт ресурсов', title: 'Учёт ресурсов', Component: Readings },
  anomalies: { nav: 'Аномалии', title: 'Аномалии и рекомендации', Component: Analytics },
  work: { nav: 'Журнал работ', title: 'Журнал работ', Component: WorkLog },
  settings: { nav: 'Справочники', title: 'Справочники', Component: Dictionaries },
}

function currentScreen() {
  const hash = window.location.hash.slice(1)
  return Object.hasOwn(screens, hash) ? hash : 'registry'
}

export default function App() {
  const [screen, setScreen] = useState(currentScreen)
  const [session, setSession] = useState(null)
  const [demo, setDemo] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { title, Component } = screens[screen]

  useEffect(() => {
    function syncScreen() {
      setScreen(currentScreen())
    }
    window.addEventListener('hashchange', syncScreen)
    return () => window.removeEventListener('hashchange', syncScreen)
  }, [])

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const result = await api('/session')
        const data = result.role ? await api('/state') : null
        if (active) {
          setDemo(data)
          setSession(result)
        }
      } catch (err) {
        if (active) setError(err.message)
      }
    }
    load()
    return () => { active = false }
  }, [])

  async function changeRole(role, password = '') {
    setBusy(true)
    setError('')
    try {
      const result = await api('/session', { method: 'POST', body: { role, password } })
      setDemo(await api('/state'))
      setSession(result)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function signOut() {
    setBusy(true)
    setError('')
    try {
      await api('/session', { method: 'DELETE' })
      setDemo(null)
      setSession({ ...session, role: null })
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  function submitLogin(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    changeRole(form.get('role'), form.get('password') ?? '')
  }

  async function mutate(path, options) {
    setBusy(true)
    setError('')
    try {
      await api(path, options)
      setDemo(await api('/state'))
      return true
    } catch (err) {
      setError(err.message)
      return false
    } finally {
      setBusy(false)
    }
  }

  const can = (...allowed) => session.role === 'admin' || allowed.includes(session.role)

  return (
    <div className="shell">
      <header className="sidebar">
        <a className="brand" href="#registry">Почта<span>Энергия</span></a>
        <nav aria-label="Разделы проекта">
          {session?.role && Object.entries(screens).map(([id, item]) => (
            <a key={id} href={`#${id}`} aria-current={screen === id ? 'page' : undefined}>{item.nav}</a>
          ))}
        </nav>
      </header>
      <main>
        <div className="page-head">
          <div><h1>{session?.role ? title : 'ПочтаЭнергия'}</h1></div>
          {session?.role && (session.demoMode ?
            <label>Роль в демо<select disabled={busy} value={session.role} onChange={(event) => changeRole(event.target.value)}>
              {Object.entries(roles).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select></label> :
            <button type="button" disabled={busy} onClick={signOut}>Выйти · {roles[session.role]}</button>)}
        </div>
        {error && <p className="panel error" role="alert">{error}</p>}
        {!session && (error ?
          <button type="button" onClick={() => window.location.reload()}>Подключиться снова</button> :
          <p role="status">Подключаемся к серверу…</p>)}
        {session && !session.role && <section className="panel">
          <h2>{session.demoMode ? 'Открыть демо' : 'Вход в систему'}</h2>
          <form className="controls" onSubmit={submitLogin}>
            <label>Роль<select name="role" defaultValue={session.demoMode ? 'admin' : 'employee'}>
              {Object.entries(roles).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select></label>
            {!session.demoMode && <label>Пароль<input name="password" type="password" required autoComplete="current-password" /></label>}
            <button disabled={busy}>Войти</button>
          </form>
        </section>}
        {demo && <Component key={`${screen}/${session.role}`} {...{ demo, mutate, can, busy }} anomalyView={screen === 'anomalies'} />}
      </main>
    </div>
  )
}
