import calendar
import json
import os
import sqlite3
from contextlib import closing, contextmanager
from datetime import date
from pathlib import Path

from .ai_context import DATABASE_PATH

ROOT = Path(__file__).resolve().parents[3]
DB_PATH = Path(os.environ.get("POST_ENERGY_DB", ROOT / "backend" / "post-energy.sqlite"))
STATUSES = {"planned": "План", "in_progress": "В работе", "done": "Выполнено"}
MACROREGIONS = {"77": "Центр", "78": "Северо-Запад", "23": "Юг", "66": "Урал", "54": "Сибирь"}
EQUIPMENT = ["LED-освещение", "Кондиционер", "Газовый котёл", "Тепловой узел"]


@contextmanager
def connect():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DB_PATH, timeout=15)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    try:
        with db:
            yield db
    finally:
        db.close()


def initialize():
    with connect() as db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE name='branches'").fetchone():
            with closing(sqlite3.connect(DATABASE_PATH.as_uri() + "?mode=ro", uri=True)) as seed:
                seed.backup(db)
        db.executescript("""
            CREATE TABLE IF NOT EXISTS field_definitions (
                id TEXT PRIMARY KEY, label TEXT NOT NULL, type TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS equipment_types (name TEXT PRIMARY KEY);
            CREATE TABLE IF NOT EXISTS reading_sources (
                meter_id TEXT NOT NULL, reading_date TEXT NOT NULL, source TEXT NOT NULL,
                PRIMARY KEY (meter_id, reading_date),
                FOREIGN KEY (meter_id, reading_date) REFERENCES readings
            );
        """)
        db.executemany("INSERT OR IGNORE INTO equipment_types VALUES (?)", [(name,) for name in EQUIPMENT])


def snapshot(db):
    branches = []
    values = {}
    for entry in db.execute("SELECT * FROM branches ORDER BY postal_code"):
        extra = json.loads(entry["custom_fields"])
        code = entry["postal_code"]
        values[code] = extra.get("values", {})
        branches.append({
            "id": code, "branchId": entry["branch_id"], "name": f"ОПС {code}",
            "region": entry["region"], "regionCode": entry["region_code"],
            "macroregion": MACROREGIONS.get(entry["region_code"], entry["region"]),
            "type": entry["branch_type"], "area": entry["area_m2"], "city": entry["city"],
            "address": entry["street_address"], "hours": entry["opening_hours"],
            "floors": extra.get("floors"), "contact": extra.get("responsible_role"),
            "equipment": extra.get("equipment", [
                EQUIPMENT[0], EQUIPMENT[2] if entry["heating_source"] == "gas" else EQUIPMENT[3],
                *([EQUIPMENT[1]] if extra.get("has_ac") else []),
            ]),
        })
    readings = [dict(row) for row in db.execute("""
        SELECT postal_code AS branchId, resource, period AS month, current_reading AS value,
               consumption, tariff_rub AS tariff, cost_rub AS cost, visitors,
               coalesce(source, 'Демо') AS source
        FROM monthly_usage LEFT JOIN reading_sources USING (meter_id, reading_date)
        ORDER BY period, postal_code, resource
    """)]
    meters = [dict(row) for row in db.execute("""
        SELECT m.meter_id AS id, b.postal_code AS branchId, m.resource, m.verification_due AS verificationDue,
               substr(r.reading_date, 1, 7) AS month, r.value_milli / 1000.0 AS value
        FROM meters m JOIN branches b USING (branch_id)
        JOIN readings r ON r.meter_id=m.meter_id AND r.reading_date=(
            SELECT max(r2.reading_date) FROM readings r2 WHERE r2.meter_id=m.meter_id
        ) ORDER BY m.resource
    """)]
    tasks = []
    for row in db.execute("""
        SELECT t.task_id AS id, b.postal_code AS branchId, t.meter_id AS meterId,
               m.resource, t.title, t.due_date AS due, t.status
        FROM maintenance t JOIN meters m USING (meter_id) JOIN branches b USING (branch_id)
        ORDER BY due, id
    """):
        tasks.append({**dict(row), "status": STATUSES[row["status"]]})
    return {
        "branches": branches, "readings": readings, "meters": meters, "tasks": tasks,
        "alerts": [dict(row) for row in db.execute("""
            SELECT postal_code AS branchId, period AS month, resource, excess_pct AS above,
                   expected_consumption AS expected, potential_saving_rub AS savings
            FROM alerts ORDER BY savings DESC
        """)],
        "tariffs": [dict(row) for row in db.execute("""
            SELECT region_code AS regionCode, resource, valid_from AS start, kopecks_per_unit / 100.0 AS rate
            FROM tariffs ORDER BY valid_from DESC
        """)],
        "fields": [dict(row) for row in db.execute("SELECT * FROM field_definitions ORDER BY rowid")],
        "fieldValues": values,
        "equipmentTypes": [row[0] for row in db.execute("SELECT name FROM equipment_types ORDER BY name")],
    }


def add_reading(db, item):
    start = item.month
    previous = db.execute("""
        SELECT m.meter_id, m.branch_id, r.reading_date, r.value_milli
        FROM meters m JOIN branches b USING (branch_id) JOIN readings r USING (meter_id)
        WHERE b.postal_code=? AND m.resource=? ORDER BY r.reading_date DESC LIMIT 1
    """, (item.branchId, item.resource)).fetchone()
    if previous is None:
        raise ValueError("Счётчик не найден.")
    last = date.fromisoformat(previous["reading_date"])
    year, month = (last.year + 1, 1) if last.month == 12 else (last.year, last.month + 1)
    parsed = date.fromisoformat(start + "-01")
    if parsed != date(year, month, 1) or parsed > date.today():
        raise ValueError(f"Следующий расчётный месяц — {year:04d}-{month:02d}.")
    value = int(item.value * 1000)
    if value < previous["value_milli"]:
        raise ValueError("Новое показание ниже предыдущего.")
    end = date(year, month, calendar.monthrange(year, month)[1]).isoformat()
    db.execute("INSERT INTO readings VALUES (?, ?, ?)", (previous["meter_id"], end, value))
    db.execute("INSERT INTO reading_sources VALUES (?, ?, ?)", (previous["meter_id"], end, item.source))
    # Unknown attendance contributes to consumption and cost, but never to per-visitor comparisons.
    db.execute("INSERT OR IGNORE INTO traffic VALUES (?, ?, 0)", (previous["branch_id"], start))
