import io
import json
import logging
import math
import os
import re
from pathlib import Path
from dotenv import load_dotenv
from gigachat import GigaChat

load_dotenv(Path(__file__).resolve().parents[3] / ".env")
logger = logging.getLogger("uvicorn.error")


def _fallback_plan(data: dict) -> dict:
    savings = round(data.get("overrun_rub", 0) * 0.5, 2)
    cost = round(savings * 4, 2)
    resource = data.get("resource", "")
    labels = {"water": "холодная вода", "heat": "тепло", "gas": "газ", "electricity": "электроэнергия"}
    actions = {
        "water": "Снимите контрольное показание после закрытия и проверьте сантехнику на утечки.",
        "heat": "Сверьте режим теплового узла с графиком работы и измерьте температуру.",
        "gas": "Проверьте расписание котла и уставку температуры.",
        "electricity": "Проверьте ночную нагрузку, таймеры освещения и режим кондиционеров.",
    }
    return {
        "reason": f"Расход по ресурсу «{labels.get(resource, resource)}» выше среднего у сопоставимых отделений.",
        "action": actions.get(resource, "Сверьте показания и график работы оборудования."),
        "estimated_cost_rub": cost,
        "monthly_savings_rub": savings,
        "payback_months": round(cost / savings, 1) if savings else None,
        "source": "fallback",
    }


def generate_recommendation(data: dict) -> dict:
    creds = os.getenv("GIGACHAT_CREDENTIALS")
    if not creds:
        return _fallback_plan(data)

    prompt = (
        "Ты инженер по энергоэффективности, проанализируй перерасход в отделении почты:\n"
        f"Отделение: {data.get('name', 'ОПС')}, регион: {data.get('region', 'РФ')}, "
        f"площадь: {data.get('area_sqm', 100)} м2\n"
        f"Ресурс: {data.get('resource', 'электроэнергия')}, "
        f"отклонение: +{data.get('overrun_percent', 30)}%, "
        f"переплата: {data.get('overrun_rub', 10000)} руб/мес\n"
        f"Оборудование: {data.get('equipment', 'не указано')}\n\n"
        "Оцени реальную стоимость закупки и монтажа в рублях (больше 0) и срок окупаемости\n"
        "Ответь только валидным JSON без markdown оберток:\n"
        '{"reason": "причина", "action": "что сделать", '
        '"estimated_cost_rub": 15000, "monthly_savings_rub": 5000, "payback_months": 3.0}'
    )

    try:
        with GigaChat(
            credentials=creds,
            scope="GIGACHAT_API_PERS",
            model="GigaChat-2",
            verify_ssl_certs=False,
            timeout=20,
            ca_bundle_file=os.getenv("GIGACHAT_CA_BUNDLE_FILE") or None,
        ) as giga:
            raw = giga.chat(prompt).choices[0].message.content.strip()

        match = re.search(r"\{.*\}", raw, re.DOTALL)
        if not match:
            return _fallback_plan(data)

        res = json.loads(match.group(0))
        cost = float(res["estimated_cost_rub"])
        savings = min(float(res["monthly_savings_rub"]), data["overrun_rub"])
        if not all(math.isfinite(value) and value > 0 for value in (cost, savings)):
            raise ValueError("Invalid financial estimates")
        if not all(isinstance(res.get(key), str) and res[key].strip() for key in ("reason", "action")):
            raise ValueError("Missing explanation")
        return {
            "reason": res["reason"][:1000], "action": res["action"][:1000],
            "estimated_cost_rub": round(cost, 2), "monthly_savings_rub": round(savings, 2),
            "payback_months": round(cost / savings, 1), "source": "gigachat",
        }
    except Exception as error:
        logger.warning("GigaChat recommendation unavailable (%s)", type(error).__name__)
        return _fallback_plan(data)


def parse_meter_image(image_bytes: bytes, filename: str = "meter.jpg", prev_value: float = 0.0) -> dict:
    creds = os.getenv("GIGACHAT_CREDENTIALS")
    fallback_val = round(prev_value + 145.5, 2) if prev_value else 12450.0

    if not creds:
        return {"value": fallback_val, "source": "fallback"}

    try:
        with GigaChat(
            credentials=creds,
            scope="GIGACHAT_API_PERS",
            model="GigaChat-2-Pro",
            verify_ssl_certs=False,
            timeout=20,
            ca_bundle_file=os.getenv("GIGACHAT_CA_BUNDLE_FILE") or None,
        ) as giga:
            buf = io.BytesIO(image_bytes)
            buf.name = filename
            uploaded = giga.upload_file(buf)

            msg = {
                "role": "user",
                "content": 'Считай текущие показания счётчика с фото. При нечитаемом числе укажи null. Ответь только JSON: {"value": 12345.6}',
                "attachments": [uploaded.id_],
            }
            raw = giga.chat({"messages": [msg]}).choices[0].message.content.strip()

        match = re.search(r"\{.*\}", raw, re.DOTALL)
        if not match:
            return {"value": fallback_val, "source": "fallback"}

        res = json.loads(match.group(0))
        value = float(res["value"])
        if not math.isfinite(value) or not 0 <= value <= 1_000_000_000:
            raise ValueError("Invalid recognition result")
        return {"value": value, "source": "gigachat"}
    except Exception as error:
        logger.warning("GigaChat vision unavailable (%s)", type(error).__name__)
        return {"value": fallback_val, "source": "fallback"}


if __name__ == "__main__":
    sample = {
        "name": "ОПС 101000",
        "region": "Москва",
        "area_sqm": 140,
        "resource": "электроэнергия",
        "overrun_percent": 42,
        "overrun_rub": 16500,
        "equipment": "люминесцентные лампы, вывеска, 2 обогревателя",
    }
    print(json.dumps(generate_recommendation(sample), ensure_ascii=False, indent=2))