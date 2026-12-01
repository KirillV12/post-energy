"""Синтетические показания для демоверсии PostCode. Только стандартная библиотека."""
import argparse
import calendar
import csv
import json
import random
import sqlite3
from collections import Counter
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent
SEED = 20261130
OPENING_DATE = "2025-11-30"
MONTHS = [(2025, 12)] + [(2026, m) for m in range(1, 12)]
RESOURCES = [
    ("electricity", "Электроэнергия", "кВт·ч"),
    ("water", "Холодная вода", "м³"),
    ("heat", "Централизованное тепло", "Гкал"),
    ("gas", "Газ для отопления", "м³"),
]
# Модельные среднемесячные температуры от января до декабря, °C.
TEMPERATURES = {
    "77": [-7, -6, 0, 7, 14, 18, 21, 19, 13, 6, 0, -5],
    "78": [-5, -5, -1, 5, 12, 16, 19, 17, 12, 6, 1, -3],
    "54": [-17, -15, -7, 4, 12, 18, 21, 18, 11, 3, -7, -14],
    "66": [-13, -11, -4, 5, 12, 17, 20, 17, 11, 4, -5, -11],
    "23": [2, 3, 7, 13, 18, 23, 26, 26, 20, 14, 8, 4],
}
# В каждом кортеже тарифы в копейках за единицу в порядке RESOURCES.
RATES = {
    "77": (875, 5940, 312500, 945),
    "78": (820, 4750, 288000, 905),
    "54": (655, 3420, 234000, 788),
    "66": (730, 4180, 258000, 815),
    "23": (755, 4450, 265000, 835),
}
# Формат обслуживания и оборудование вымышлены для каждого адреса.
FORMATS = [
    ("Городское малое", 75, 110, "пн–сб 09:00–18:00", 12),
    ("Городское стандартное", 120, 190, "пн–сб 08:00–20:00", 15),
    ("Городское крупное", 205, 320, "ежедневно 08:00–20:00", 18),
]
CASES = {
    ("105005", "2026-11", "water"): (
        3.4, "Утечка воды в санузле", "Снять контрольное показание после закрытия и осмотреть сантехнику."),
    ("191023", "2026-10", "electricity"): (
        1.65, "Освещение оставалось включённым после закрытия", "Проверить таймеры и ночной график освещения."),
    ("630001", "2026-02", "gas"): (
        1.65, "Сбился режим газового отопления", "Проверить расписание котла и уставку температуры."),
    ("620062", "2026-03", "heat"): (
        1.75, "Завышена уставка отопления", "Сверить уставку теплового узла с графиком работы."),
    ("350004", "2026-07", "electricity"): (
        1.85, "Кондиционер работал после закрытия", "Проверить таймер кондиционера и его режим ночью."),
}


def milli(value):
    return int(value * 1000 + 0.5)


def normal_use(resource, area, visitors, days, temperature, cooling, efficiency):
    """Месячное потребление до шума и сценарной надбавки."""
    heating = max(18 - temperature, 0) if temperature < 9 else 0
    if resource == "heat":
        return area * heating * days * 0.000040 * efficiency
    if resource == "gas":
        return area * heating * days * 0.0054 * efficiency
    if resource == "water":
        return (0.004 * visitors + 0.0017 * area * days) * efficiency
    lighting = 0.19 + 0.0022 * max(12 - temperature, 0)
    air_conditioning = 0.019 * max(temperature - 14, 0) if cooling else 0
    return (area * days * (lighting + air_conditioning) + visitors * 0.035) * efficiency


def add_branch(db, rng, loc, index):
    code = loc["postal_code"]
    region = loc["region_code"]
    branch = "OPS-" + code
    group = index // 3
    kind, low, high, hours, visits_per_m2 = FORMATS[group]
    area = rng.randint(low, high)
    heating = "gas" if group == 0 and region in ("23", "54", "66") else "heat"
    cooling = group >= 1 or region == "23"
    efficiency = rng.uniform(0.95, 1.05)
    custom = {"has_ac": cooling, "floors": 1 if group < 2 else 2,
              "service_windows": 2 + group * 2, "responsible_role": "Начальник ОПС"}
    db.execute("INSERT INTO branches VALUES (?,?,?,?,?,?,?,?,?,?,?)",
               (branch, code, region, loc["region"], loc["city"], loc["street_address"],
                kind, area, "gas" if heating == "gas" else "district", hours,
                json.dumps(custom, ensure_ascii=False)))
    totals = {}
    for resource in ("electricity", "water", heating):
        meter = f"{code}-{resource}"
        totals[resource] = rng.randrange(50_000, 1_000_000) * 100
        due = "2026-12-05" if (code, resource) == ("105005", "water") else date(
            2027, rng.randint(1, 12), rng.randint(1, 28)).isoformat()
        db.execute("INSERT INTO meters VALUES (?,?,?,?)", (meter, branch, resource, due))
        db.execute("INSERT INTO readings VALUES (?,?,?)", (meter, OPENING_DATE, totals[resource]))
        db.execute("INSERT INTO maintenance VALUES (?,?,?,?,?)",
                   ("VERIFY-" + meter, meter, "Поверка счётчика", due, "planned"))

    for year, month in MONTHS:
        days = calendar.monthrange(year, month)[1]
        period = f"{year}-{month:02}"
        closing = date(year, month, days).isoformat()
        temperature = TEMPERATURES[region][month - 1]
        open_days = days if group == 2 else sum(
            date(year, month, day).weekday() != 6 for day in range(1, days + 1))
        demand = {1: 0.90, 7: 0.92, 8: 0.94, 11: 1.08, 12: 1.25}.get(month, 1.0)
        visitors = round(area * visits_per_m2 * open_days / 26 * demand * rng.uniform(0.96, 1.04))
        db.execute("INSERT INTO traffic VALUES (?,?,?)", (branch, period, visitors))
        for resource in totals:
            meter = f"{code}-{resource}"
            value = normal_use(resource, area, visitors, days, temperature, cooling, efficiency)
            baseline = milli(value * rng.uniform(0.97, 1.03))
            case = CASES.get((code, period, resource))
            extra = round(baseline * (case[0] - 1)) if case else 0
            totals[resource] += baseline + extra
            db.execute("INSERT INTO readings VALUES (?,?,?)", (meter, closing, totals[resource]))
            if case:
                db.execute("INSERT INTO demo_cases VALUES (?,?,?,?,?,?)",
                           (meter, closing, baseline, extra, case[1], case[2]))


def build_database(db, seed):
    db.executescript((ROOT / "schema.sql").read_text(encoding="utf-8"))
    db.executemany("INSERT INTO resources VALUES (?,?,?)", RESOURCES)
    for region, rates in RATES.items():
        for (resource, _, _), rate in zip(RESOURCES, rates):
            db.executemany("INSERT INTO tariffs VALUES (?,?,?,?)", [
                (region, resource, "2025-12-01", rate),
                (region, resource, "2026-07-01", (rate * 105 + 50) // 100),
            ])
    seen = Counter()
    rng = random.Random(seed)
    with (ROOT / "locations.csv").open(encoding="utf-8", newline="") as source:
        for loc in csv.DictReader(source):
            region = loc["region_code"]
            add_branch(db, rng, loc, seen[region])
            seen[region] += 1
    if set(seen) != set(TEMPERATURES) or any(count != 9 for count in seen.values()):
        raise ValueError("В справочнике ожидаются девять отделений каждого из пяти регионов.")
    db.commit()


def export(db, folder):
    csv_dir = folder / "csv"
    csv_dir.mkdir()
    exports = {
        "branches": "postal_code", "resources": "resource", "tariffs": "region_code, resource, valid_from",
        "meters": "meter_id", "readings": "meter_id, reading_date", "traffic": "branch_id, period",
        "maintenance": "due_date, task_id", "monthly_usage": "period, postal_code, resource",
        "alerts": "period, postal_code, resource", "demo_cases": "reading_date, meter_id",
    }
    for name, order in exports.items():
        cursor = db.execute(f"SELECT * FROM {name} ORDER BY {order}")
        with (csv_dir / (name + ".csv")).open("w", encoding="utf-8-sig", newline="") as f:
            writer = csv.writer(f)
            writer.writerow([column[0] for column in cursor.description])
            writer.writerows(cursor)


def validate(db):
    if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok" or db.execute("PRAGMA foreign_key_check").fetchone():
        raise ValueError("Нарушена целостность базы.")
    counts = {"branches": 45, "meters": 135, "traffic": 540, "readings": 1755, "monthly_usage": 1620}
    for name, expected in counts.items():
        if db.execute(f"SELECT count(*) FROM {name}").fetchone()[0] != expected:
            raise ValueError(f"Неверное число строк в {name}.")
    if db.execute("SELECT 1 FROM monthly_usage WHERE consumption < 0 OR tariff_rub IS NULL LIMIT 1").fetchone():
        raise ValueError("Отрицательный расход или отсутствующий тариф.")
    labels = set(db.execute("SELECT meter_id, substr(reading_date,1,7) FROM demo_cases"))
    detected = set(db.execute("SELECT meter_id, period FROM alerts"))
    if len(labels) != len(CASES) or labels != detected:
        raise ValueError(f"Детектор и контрольные случаи разошлись: {labels ^ detected}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True, help="Новая папка для результатов")
    parser.add_argument("--seed", type=int, default=SEED, help="Начальное число генератора")
    args = parser.parse_args()
    out = args.out.resolve()
    if out.exists():
        parser.error(f"Папка уже существует. Укажите новую папку: {out}")
    out.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=out.parent) as temp:
        stage = Path(temp) / "dataset"
        stage.mkdir()
        db = sqlite3.connect(stage / "postcode.sqlite")
        try:
            build_database(db, args.seed)
            validate(db)
            export(db, stage)
        finally:
            db.close()
        stage.rename(out)
    print(f"Готово: {out} (45 отделений, 1620 месячных расходов, 5 аномалий)")


if __name__ == "__main__":
    main()
