import json
import sqlite3
from contextlib import closing
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[3]
DATABASE_PATH = PROJECT_ROOT / "dataset" / "data" / "postcode.sqlite"


def _connect(db_path: str | Path) -> sqlite3.Connection:
    connection = sqlite3.connect(Path(db_path).resolve().as_uri() + "?mode=ro", uri=True)
    connection.row_factory = sqlite3.Row
    return connection


def get_branch_ai_context(
    db_path: str | Path, branch_id: str, period: str = "2026-11", resource: str | None = None
) -> dict | None:
    with closing(_connect(db_path)) as db:
        row = db.execute(
            """
            SELECT b.postal_code, b.city, b.street_address, b.region, b.area_m2,
                   b.heating_source, b.custom_fields, a.resource, a.excess_pct,
                   a.potential_saving_rub
              FROM branches AS b
              JOIN alerts AS a ON a.branch_id = b.branch_id
             WHERE b.branch_id = ? AND a.period = ? AND (? IS NULL OR a.resource = ?)
             ORDER BY a.potential_saving_rub DESC, a.meter_id
             LIMIT 1
            """,
            (branch_id, period, resource, resource),
        ).fetchone()
    if row is None:
        return None

    fields = json.loads(row["custom_fields"])
    equipment = (
        f"Отопление: {row['heating_source']}, "
        f"кондиционер: {'да' if fields.get('has_ac') else 'нет'}, "
        f"окон обслуживания: {fields.get('service_windows', 2)}"
    )
    return {
        "name": f"ОПС {row['postal_code']} ({row['city']}, {row['street_address']})",
        "region": row["region"],
        "area_sqm": row["area_m2"],
        "resource": row["resource"],
        "overrun_percent": row["excess_pct"],
        "overrun_rub": row["potential_saving_rub"],
        "equipment": equipment,
    }


def get_previous_meter_value(db_path: str | Path, meter_id: str) -> float | None:
    """Неизвестный счётчик возвращает None, новый счётчик без истории — 0."""
    with closing(_connect(db_path)) as db:
        row = db.execute(
            """
            SELECT coalesce(r.value_milli, 0) / 1000.0 AS previous_value
              FROM meters AS m
              LEFT JOIN readings AS r ON r.meter_id = m.meter_id
             WHERE m.meter_id = ?
             ORDER BY r.reading_date DESC
             LIMIT 1
            """,
            (meter_id,),
        ).fetchone()
    return row["previous_value"] if row is not None else None
