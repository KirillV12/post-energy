import { useState } from 'react'

const branches = [
  { id: '101000', name: 'ОПС Москва 101000', city: 'Москва', areaSqm: 120 },
  { id: '190000', name: 'ОПС Санкт-Петербург 190000', city: 'Санкт-Петербург', areaSqm: 95 },
  { id: '420000', name: 'ОПС Казань 420000', city: 'Казань', areaSqm: 80 },
]

export default function App() {

  const [query, setQuery] = useState('')
  const [selectedBranch, setSelectedBranch] = useState(null)
  const normalizedQuery = query.trim().toLowerCase()

  const visibleBranches = branches.filter((branch) =>
    [branch.id, branch.name, branch.city].some((value) =>
      value.toLowerCase().includes(normalizedQuery),
    ),
  )

  return (
    <main>
      <h1>Реестр почтовых отделений</h1>
            <label>
        Поиск отделений{' '}
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Индекс, название или город"
        />
      </label>

      <p>Найдено отделений: {visibleBranches.length} из {branches.length}</p>

      {visibleBranches.length === 0 && <p>Отделения не найдены.</p>}

      <table>
        <thead>
          <tr>
            <th scope="col">Индекс</th>
            <th scope="col">Отделение</th>
            <th scope="col">Город</th>
            <th scope="col">Площадь, м²</th>
          </tr>
        </thead>
        <tbody>
          {visibleBranches.map((branch) => (
            <tr key={branch.id}>
              <td>{branch.id}</td>
              <td>
                <button type="button" onClick={() => setSelectedBranch(branch)}>
                  {branch.name}
                </button>
              </td>
              <td>{branch.city}</td>
              <td>{branch.areaSqm}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {selectedBranch && (
        <section>
          <h2>{selectedBranch.name}</h2>

          <dl>
            <dt>Индекс</dt>
            <dd>{selectedBranch.id}</dd>

            <dt>Город</dt>
            <dd>{selectedBranch.city}</dd>

            <dt>Площадь</dt>
            <dd>{selectedBranch.areaSqm} м²</dd>
          </dl>

          <button type="button" onClick={() => setSelectedBranch(null)}>
            Закрыть карточку
          </button>
        </section>
      )}
    </main>
  )
}