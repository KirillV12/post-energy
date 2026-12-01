import { useEffect, useState } from 'react'
import Analytics from './Analytics.jsx'
import { Dictionaries, WorkLog } from './Operations.jsx'
import Readings from './Readings.jsx'
import Registry from './Registry.jsx'
import { makeInitialDemo } from './demoData.js'

const storageKey = 'post-energy-demo-v1'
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

function loadDemo() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey))
    if (saved && Array.isArray(saved.readings) && saved.readings.length &&
      Array.isArray(saved.tasks) && Array.isArray(saved.fields) && saved.fieldValues &&
      Array.isArray(saved.equipmentTypes) && saved.branchEquipment && saved.tariffs) return saved
  } catch {
    // The demo can run in memory if browser storage is unavailable.
  }
  return makeInitialDemo()
}

export default function App() {
  const [screen, setScreen] = useState(currentScreen)
  const [demo, updateDemo] = useState(loadDemo)
  const [storageError, setStorageError] = useState(false)
  const { title, Component } = screens[screen]

  useEffect(() => {
    function syncScreen() {
      setScreen(currentScreen())
    }
    window.addEventListener('hashchange', syncScreen)
    return () => window.removeEventListener('hashchange', syncScreen)
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(demo))
      queueMicrotask(() => setStorageError(false))
    } catch {
      queueMicrotask(() => setStorageError(true))
    }
  }, [demo])

  return (
    <div className="shell">
      <header className="sidebar">
        <a className="brand" href="#registry">Почта<span>Энергия</span></a>
        <nav aria-label="Разделы проекта">
          {Object.entries(screens).map(([id, item]) => (
            <a key={id} href={`#${id}`} aria-current={screen === id ? 'page' : undefined}>{item.nav}</a>
          ))}
        </nav>
      </header>
      <main>
        <div className="page-head">
          <div><p className="eyebrow">Демонстрационные данные</p><h1>{title}</h1></div>
        </div>
        {storageError && <p className="panel error" role="alert">Браузер заблокировал сохранение. Изменения доступны до перезагрузки страницы.</p>}
        <Component key={screen} {...{ demo, updateDemo }} anomalyView={screen === 'anomalies'} />
      </main>
    </div>
  )
}
