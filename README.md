# ПочтаЭнергия

Веб-сервис учёта ресурсов и эксплуатации почтовых отделений.

## Локальный запуск на Windows

Из корня репозитория запустите демо одной командой:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\start-demo.ps1
```

Для отдельной чистой демобазы добавьте `-FreshData`. Порт можно выбрать через `-Port 8021`.
Для первого запуска нужны CPython 3.11+ и Node.js 24.

Из корня репозитория с обычным CPython 3.13 и Node.js 24 выполните:

```powershell
py -3.13 -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
.venv/Scripts/python.exe -m uvicorn backend.app.main:app
```

Откройте [сайт](http://127.0.0.1:8000/) или [Swagger](http://127.0.0.1:8000/docs).
База SQLite заполняется при первом запуске. Приложение сохраняет новые данные в `backend/post-energy.sqlite`.
Для разработки можно дополнительно запустить `npm.cmd --prefix frontend run dev`. Vite перенаправит запросы API на порт 8000.

В демо можно переключаться между пятью ролями. Аудитор просматривает данные и скачивает выгрузки. При размещении за пределами локального компьютера настройте отдельные пароли ролей через `POST_ENERGY_EMPLOYEE_PASSWORD`, `POST_ENERGY_MANAGER_PASSWORD`, `POST_ENERGY_OPERATIONS_PASSWORD`, `POST_ENERGY_AUDITOR_PASSWORD` и `POST_ENERGY_ADMIN_PASSWORD`. Если задан хотя бы один пароль, вход без пароля отключается. Для HTTPS задайте `POST_ENERGY_HTTPS=1`. Настройте постоянный `POST_ENERGY_SESSION_SECRET` и путь к сохраняемому файлу `POST_ENERGY_DB` в окружении.

Для живых рекомендаций и распознавания фото задайте `GIGACHAT_CREDENTIALS` в окружении или локальном `.env`. При необходимости задайте `GIGACHAT_CA_BUNDLE_FILE` с путём к доверенному пакету сертификатов. Без ключа доступны расчётные рекомендации и ручной ввод. Контрольная аномалия находится на вкладке «Аномалии» за ноябрь 2026 года, ресурс «Вода», ОПС 105005.

```powershell
npm.cmd --prefix frontend run lint
.venv/Scripts/python.exe -m unittest discover -s backend/tests -v
```

## Запуск в Docker

Создайте в корне репозитория файл `.env` (на основе `.env.example`) и укажите ключ `GIGACHAT_CREDENTIALS`. Затем запустите сборку одной командой:

```bash
docker compose up -d --build
Сервис станет доступен на порту 80 (http://localhost). Рабочая база SQLite сохраняется в директорию runtime_data/ и не теряется при перезапуске контейнера.
