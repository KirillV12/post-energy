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

export function tariffFor(tariffs, regionCode, resource, month) {
  return tariffs.find((item) => item.regionCode === regionCode &&
    item.resource === resource && item.start <= `${month}-01`)?.rate
}

export function followingMonth(month) {
  const [year, number] = month.split('-').map(Number)
  return monthKey(new Date(year, number, 1))
}
