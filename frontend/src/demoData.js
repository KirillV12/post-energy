export const branchTypes = ['Городское', 'Сельское', 'Сортировочный центр']

export const branches = [
  ['101000', 'Москва', 'Центр', 0, 120, 'ул. Мясницкая, 26', 1, 1800],
  ['109000', 'Москва', 'Центр', 0, 110, 'ул. Таганская, 1', 1, 1600],
  ['140150', 'Быково', 'Центр', 1, 65, 'ул. Праволинейная, 4', 1, 420],
  ['190000', 'Санкт-Петербург', 'Северо-Запад', 0, 95, 'ул. Почтамтская, 9', 2, 1400],
  ['191000', 'Санкт-Петербург', 'Северо-Запад', 0, 100, 'Невский проспект, 78', 1, 1550],
  ['420000', 'Казань', 'Поволжье', 0, 80, 'ул. Кремлёвская, 8', 1, 1050],
  ['420300', 'Казань', 'Поволжье', 2, 380, 'ул. Вокзальная, 3', 2, 0],
  ['420100', 'Казань', 'Поволжье', 0, 90, 'ул. Фучика, 52', 1, 1250],
].map(([id, city, region, type, area, address, floors, visitors]) => ({
  id, city, region, type: branchTypes[type], area, address, floors, visitors,
  name: `ОПС ${city} ${id}`,
  hours: type === 2 ? 'Круглосуточно' : '08:00–20:00',
  contact: 'Дежурный по отделению',
  equipment: type === 2 ? ['Тепловая завеса', 'Вентиляция'] : ['LED-освещение', 'Кондиционер'],
}))

export const resources = {
  electricity: { label: 'Электроэнергия', unit: 'кВт·ч', tariff: 7.2, base: 6 },
  water: { label: 'Вода', unit: 'м³', tariff: 59, base: 0.13 },
  heat: { label: 'Тепло', unit: 'Гкал', tariff: 2800, base: 0.032 },
  gas: { label: 'Газ', unit: 'м³', tariff: 8.6, base: 0.33 },
}

export const monthKey = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`

export function relativeMonth(offset) {
  const now = new Date()
  return monthKey(new Date(now.getFullYear(), now.getMonth() + offset, 1))
}

const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'short', year: 'numeric' })
const numberFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 })
export const formatMonth = (month) => monthFormat.format(new Date(`${month}-01T12:00:00`))
export const number = (value) => numberFormat.format(value)
export const money = (value) => `${number(Math.round(value * 100) / 100)} ₽`
export const round = (value) => Math.round(value * 1000) / 1000

function seedReadings() {
  return branches.flatMap((branch, branchIndex) =>
    Object.entries(resources).flatMap(([resource, details]) => {
      let value = branch.area * 10
      return Array.from({ length: 12 }, (_, index) => {
        const month = relativeMonth(index - 12)
        const calendarMonth = Number(month.slice(5))
        const cold = calendarMonth <= 3 || calendarMonth >= 10
        const season = resource === 'heat' ? (cold ? 1.55 : 0.3)
          : resource === 'electricity' && cold ? 1.2 : 1
        const spike = index >= 10 && branchIndex % 3 === 0 && resource === 'electricity' ? 1.9 : 1
        const consumption = round(branch.area * details.base * season * spike * (0.95 + ((branchIndex + index * 3) % 8) / 100))
        value = round(value + consumption)
        return {
          branchId: branch.id, resource, month, value, consumption,
          tariff: details.tariff, cost: round(consumption * details.tariff), source: 'Демо',
        }
      })
    }),
  )
}

export function meterKey(branchId, resource) {
  return `${branchId}/${resource}`
}

export function latestMeters(readings) {
  const latest = new Map()
  for (const reading of readings) {
    const key = meterKey(reading.branchId, reading.resource)
    if (!latest.has(key) || latest.get(key).month < reading.month) latest.set(key, reading)
  }
  return latest
}

export function makeInitialDemo() {
  const localDate = (offset) => {
    const date = new Date()
    date.setDate(date.getDate() + offset)
    return `${monthKey(date)}-${String(date.getDate()).padStart(2, '0')}`
  }
  return {
    readings: seedReadings(),
    tariffs: Object.fromEntries(Object.entries(resources).map(([id, resource]) => [id, resource.tariff])),
    tasks: [
      { id: 'check', branchId: '101000', title: 'Поверка счётчика воды', due: localDate(5), status: 'План' },
      { id: 'service', branchId: '190000', title: 'ТО кондиционеров', due: localDate(12), status: 'В работе' },
      { id: 'light', branchId: '420000', title: 'Замена ламп', due: localDate(-3), status: 'Выполнено' },
    ],
    fields: [],
    fieldValues: {},
    equipmentTypes: [...new Set(branches.flatMap((branch) => branch.equipment))],
    branchEquipment: {},
  }
}

export function exportCsv(filename, rows) {
  const csv = rows.map((row) => row.map((value) => {
    const escaped = typeof value === 'string' && /^[=+\-@\t\r\n]/.test(value) ? `'${value}` : value
    return `"${String(escaped).replaceAll('"', '""')}"`
  }).join(';')).join('\r\n')
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
