export async function api(path, { method = 'GET', body } = {}) {
  const file = body instanceof FormData
  const response = await fetch(`/api${path}`, {
    method,
    headers: body && !file ? { 'Content-Type': 'application/json' } : undefined,
    body: file ? body : body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    const message = typeof data.detail === 'string' ? data.detail :
      response.status === 422 ? 'Проверьте введённые данные.' : 'Запрос не выполнен. Повторите попытку.'
    throw new Error(message)
  }
  return response.status === 204 ? null : response.json()
}
