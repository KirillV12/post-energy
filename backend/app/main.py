import hashlib
import hmac
import io
import json
import math
import os
import secrets
import sqlite3
import time
from contextlib import asynccontextmanager
from datetime import date
from decimal import Decimal
from typing import Annotated, Literal
from uuid import uuid4

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.staticfiles import StaticFiles
from openpyxl import Workbook
from pydantic import BaseModel, Field

load_dotenv()

from .api.ai import build_router
from .data.store import ROOT, STATUSES, add_reading, connect, initialize, snapshot

Role = Literal["employee", "manager", "operations", "admin", "auditor"]
Resource = Literal["electricity", "water", "heat", "gas"]
Month = Annotated[str, Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")]
roles = ("employee", "manager", "operations", "admin", "auditor")
passwords = {role: os.getenv(f"POST_ENERGY_{role.upper()}_PASSWORD", "") for role in roles}
demo_mode = not any(passwords.values())
secret = os.getenv("POST_ENERGY_SESSION_SECRET", "").encode() or secrets.token_bytes(32)
secure_cookie = os.getenv("POST_ENERGY_HTTPS") == "1"
cookie_name = "post_energy_session"
session_seconds = 8 * 3600


@asynccontextmanager
async def lifespan(app):
    initialize()
    yield


app = FastAPI(title="ПочтаЭнергия", lifespan=lifespan)


def signature(payload):
    return hmac.new(secret, payload.encode(), hashlib.sha256).hexdigest()


def current_role(request: Request):
    token = request.cookies.get(cookie_name, "")
    payload, _, digest = token.rpartition(".")
    role, _, expires = payload.partition(".")
    if role in roles and expires.isdigit() and hmac.compare_digest(signature(payload), digest):
        if int(expires) > time.time():
            return role
    raise HTTPException(401, "Выберите роль и войдите в систему.")


def permitted(*allowed):
    def check(role: Annotated[str, Depends(current_role)]):
        if role not in (*allowed, "admin"):
            raise HTTPException(403, "У этой роли нет права на изменение.")
    return Depends(check)


class Session(BaseModel):
    role: Role
    password: str = Field(default="", max_length=256)


@app.get("/api/session")
def session(request: Request):
    try:
        role = current_role(request)
    except HTTPException:
        role = None
    return {"role": role, "demoMode": demo_mode}


@app.post("/api/session")
def login(item: Session, response: Response):
    expected = passwords[item.role]
    if not demo_mode and (not expected or not hmac.compare_digest(item.password.encode(), expected.encode())):
        raise HTTPException(401, "Для выбранной роли указан неверный пароль.")
    payload = f"{item.role}.{int(time.time()) + session_seconds}"
    response.set_cookie(
        cookie_name, f"{payload}.{signature(payload)}", max_age=session_seconds,
        httponly=True, samesite="strict", secure=secure_cookie,
    )
    return {"role": item.role, "demoMode": demo_mode}


@app.delete("/api/session", status_code=204)
def logout(response: Response):
    response.delete_cookie(cookie_name, secure=secure_cookie, samesite="strict", httponly=True)


@app.get("/api/health")
def health():
    with connect() as db:
        return {"status": "ok", "branches": db.execute("SELECT count(*) FROM branches").fetchone()[0]}


@app.get("/api/state", dependencies=[Depends(current_role)])
def state():
    with connect() as db:
        db.execute("BEGIN")
        return snapshot(db)


@app.get("/api/branches", dependencies=[Depends(current_role)])
def branches(limit: Annotated[int, Field(ge=1, le=500)] = 100, offset: Annotated[int, Field(ge=0)] = 0):
    with connect() as db:
        return [dict(row) for row in db.execute(
            "SELECT * FROM branches ORDER BY postal_code LIMIT ? OFFSET ?", (limit, offset),
        )]


@app.get("/api/monthly-usage", dependencies=[Depends(current_role)])
def usage(period: Month, resource: Resource | None = None):
    with connect() as db:
        return [dict(row) for row in db.execute(
            "SELECT * FROM monthly_usage WHERE period=? AND (? IS NULL OR resource=?) ORDER BY postal_code, resource",
            (period, resource, resource),
        )]


@app.get("/api/alerts", dependencies=[Depends(current_role)])
def alerts(period: Month):
    with connect() as db:
        return [dict(row) for row in db.execute(
            "SELECT * FROM alerts WHERE period=? ORDER BY potential_saving_rub DESC", (period,),
        )]


class ExportSheet(BaseModel):
    rows: list[list[str | int | float | None]] = Field(min_length=1, max_length=10000)


@app.post("/api/export/xlsx", dependencies=[Depends(current_role)])
def export_excel(sheet: ExportSheet):
    book = Workbook()
    worksheet = book.active
    worksheet.title = "Данные"
    for row_index, values in enumerate(sheet.rows, start=1):
        if not 1 <= len(values) <= 24:
            raise HTTPException(422, "В таблице должно быть от 1 до 24 столбцов.")
        for column, value in enumerate(values, start=1):
            if isinstance(value, str) and (len(value) > 4000 or any(ord(char) < 32 and char not in "\t\r\n" for char in value)):
                raise HTTPException(422, "Таблица содержит недопустимый текст.")
            if isinstance(value, float) and not math.isfinite(value):
                raise HTTPException(422, "Таблица содержит недопустимое число.")
            cell = worksheet.cell(row_index, column, value)
            if isinstance(value, str):
                cell.data_type = "s"
    worksheet.freeze_panes = "A2"
    output = io.BytesIO()
    book.save(output)
    return Response(output.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")


class Reading(BaseModel):
    branchId: str = Field(pattern=r"^\d{6}$")
    resource: Resource
    month: Month
    value: Decimal = Field(ge=0, le=1_000_000_000, decimal_places=3)
    source: Literal["Вручную", "CSV", "Фото"] = "Вручную"


@app.post("/api/readings", status_code=201, dependencies=[permitted("employee", "manager")])
def save_readings(items: Annotated[list[Reading], Field(min_length=1, max_length=500)]):
    try:
        with connect() as db:
            db.execute("BEGIN IMMEDIATE")
            for item in sorted(items, key=lambda entry: entry.month):
                add_reading(db, item)
    except (ValueError, sqlite3.IntegrityError) as exc:
        raise HTTPException(422, str(exc)) from exc
    return {"saved": len(items)}


class Task(BaseModel):
    meterId: str = Field(max_length=80)
    title: str = Field(min_length=1, max_length=100)
    due: date


@app.post("/api/tasks", status_code=201, dependencies=[permitted("operations", "manager")])
def add_task(item: Task):
    if not item.title.strip():
        raise HTTPException(422, "Введите название работы.")
    with connect() as db:
        if not db.execute("SELECT 1 FROM meters WHERE meter_id=?", (item.meterId,)).fetchone():
            raise HTTPException(404, "Счётчик не найден.")
        db.execute("INSERT INTO maintenance VALUES (?, ?, ?, ?, 'planned')",
                   (uuid4().hex, item.meterId, item.title.strip(), item.due.isoformat()))
    return {"saved": True}


class TaskStatus(BaseModel):
    status: Literal["План", "В работе", "Выполнено"]


@app.patch("/api/tasks/{task_id}", dependencies=[permitted("operations", "manager")])
def update_task(task_id: str, item: TaskStatus):
    status = next(key for key, label in STATUSES.items() if label == item.status)
    with connect() as db:
        if not db.execute("UPDATE maintenance SET status=? WHERE task_id=?", (status, task_id)).rowcount:
            raise HTTPException(404, "Работа не найдена.")
    return {"saved": True}


class CustomField(BaseModel):
    label: str = Field(min_length=1, max_length=50)
    type: Literal["text", "number", "date", "checkbox"]


class Equipment(BaseModel):
    name: str = Field(min_length=1, max_length=65)


@app.post("/api/fields", status_code=201, dependencies=[permitted()])
def add_field(item: CustomField):
    name = item.label.strip()
    with connect() as db:
        db.execute("BEGIN IMMEDIATE")
        if not name or name.casefold() in {row[0].casefold() for row in db.execute("SELECT label FROM field_definitions")}:
            raise HTTPException(422, "Укажите новое название поля.")
        db.execute("INSERT INTO field_definitions VALUES (?, ?, ?)", (uuid4().hex, name, item.type))
    return {"saved": True}


@app.post("/api/equipment", status_code=201, dependencies=[permitted()])
def add_equipment(item: Equipment):
    name = item.name.strip()
    with connect() as db:
        db.execute("BEGIN IMMEDIATE")
        if not name or name.casefold() in {row[0].casefold() for row in db.execute("SELECT name FROM equipment_types")}:
            raise HTTPException(422, "Укажите новое название оборудования.")
        db.execute("INSERT INTO equipment_types VALUES (?)", (name,))
    return {"saved": True}


class FieldValue(BaseModel):
    value: str | float | bool


@app.put("/api/branches/{postal_code}/fields/{field_id}", dependencies=[permitted("manager")])
def update_field(postal_code: str, field_id: str, item: FieldValue):
    with connect() as db:
        field = db.execute("SELECT type FROM field_definitions WHERE id=?", (field_id,)).fetchone()
        if not field:
            raise HTTPException(404, "Поле не найдено.")
        value = item.value
        try:
            if field["type"] == "checkbox" and not isinstance(value, bool):
                raise ValueError
            if field["type"] == "number" and value != "":
                if isinstance(value, bool) or not math.isfinite(float(value)):
                    raise ValueError
                value = float(value)
            if field["type"] == "date" and value != "":
                value = date.fromisoformat(str(value)).isoformat()
            if field["type"] == "text" and (not isinstance(value, str) or len(value) > 500):
                raise ValueError
        except ValueError as exc:
            raise HTTPException(422, "Значение не соответствует типу поля.") from exc
        if not db.execute("""
            UPDATE branches SET custom_fields=json_set(custom_fields, ?, json(?)) WHERE postal_code=?
        """, (f"$.values.{field_id}", json.dumps(value), postal_code)).rowcount:
            raise HTTPException(404, "Отделение не найдено.")
    return {"saved": True}


@app.put("/api/branches/{postal_code}/equipment", dependencies=[permitted("manager", "operations")])
def update_equipment(postal_code: str, items: Annotated[list[str], Field(max_length=100)]):
    with connect() as db:
        known = {entry[0] for entry in db.execute("SELECT name FROM equipment_types")}
        if not set(items) <= known:
            raise HTTPException(422, "Выберите оборудование из справочника.")
        if not db.execute("""
            UPDATE branches SET custom_fields=json_set(custom_fields, '$.equipment', json(?)) WHERE postal_code=?
        """, (json.dumps(list(dict.fromkeys(items))), postal_code)).rowcount:
            raise HTTPException(404, "Отделение не найдено.")
    return {"saved": True}


class Tariff(BaseModel):
    regionCode: str
    resource: Resource
    month: Month
    rate: Decimal = Field(gt=0, le=1_000_000, decimal_places=2)


@app.post("/api/tariffs", status_code=201, dependencies=[permitted()])
def add_tariff(item: Tariff):
    if item.month < date.today().strftime("%Y-%m"):
        raise HTTPException(422, "Новый тариф можно ввести с текущего или будущего месяца.")
    with connect() as db:
        db.execute("BEGIN IMMEDIATE")
        if not db.execute("SELECT 1 FROM branches WHERE region_code=?", (item.regionCode,)).fetchone():
            raise HTTPException(404, "Регион не найден.")
        if db.execute("""
            SELECT 1 FROM monthly_usage WHERE region_code=? AND resource=? AND period>=? LIMIT 1
        """, (item.regionCode, item.resource, item.month)).fetchone():
            raise HTTPException(409, "Показания за этот период уже сохранены. Выберите более поздний месяц.")
        db.execute("""
            INSERT INTO tariffs VALUES (?, ?, ?, ?)
            ON CONFLICT(region_code, resource, valid_from) DO UPDATE SET kopecks_per_unit=excluded.kopecks_per_unit
        """, (item.regionCode, item.resource, item.month + "-01", int(item.rate * 100)))
    return {"saved": True}


app.include_router(build_router(
    read=Depends(current_role), recognize_access=permitted("employee", "manager"),
))

frontend = ROOT / "frontend" / "dist"
if frontend.is_dir():
    app.mount("/", StaticFiles(directory=frontend, html=True), name="frontend")
