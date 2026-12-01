import io
import json
import os
import re
from pathlib import Path
from dotenv import load_dotenv
from gigachat import GigaChat

load_dotenv(Path(__file__).resolve().parents[3] / ".env")


def _fallback_plan(data: dict) -> dict:
    overrun = data.get("overrun_rub", 10000)
    resource = data.get("resource", "электроэнергия")

    savings = max(int(overrun * 0.7), 1500)
    cost = int(savings * 3.2)

    return {
        "reason": f'Перерасход по ресурсу "{resource}" выше нормы по региону',
        "action": "Проверить режим работы оборудования, отключить лишние потребители в нерабочие часы и сверить счетчики",
        "estimated_cost_rub": cost,
        "monthly_savings_rub": savings,
        "payback_months": round(cost / savings, 1),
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
            verify_ssl_certs=True,
            ca_bundle_file=os.getenv("GIGACHAT_CA_BUNDLE_FILE") or None,
        ) as giga:
            raw = giga.chat(prompt).choices[0].message.content.strip()

        match = re.search(r"\{.*\}", raw, re.DOTALL)
        if not match:
            return _fallback_plan(data)

        res = json.loads(match.group(0))
        # страховка, если модель все же вернула 0 в затратах
        if not res.get("estimated_cost_rub"):
            res["estimated_cost_rub"] = int(res.get("monthly_savings_rub", 5000) * 2.5)
        if not res.get("payback_months") and res.get("monthly_savings_rub"):
            res["payback_months"] = round(res["estimated_cost_rub"] / res["monthly_savings_rub"], 1)

        res["source"] = "gigachat"
        return res
    except Exception as e:
        print(f"GigaChat error: {e}")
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
            verify_ssl_certs=True,
            ca_bundle_file=os.getenv("GIGACHAT_CA_BUNDLE_FILE") or None,
        ) as giga:
            buf = io.BytesIO(image_bytes)
            buf.name = filename
            uploaded = giga.upload_file(buf)

            msg = {
                "role": "user",
                "content": 'Считай текущие показания счётчика с фото. Ответь только JSON: {"value": 12345.6}',
                "attachments": [uploaded.id_],
            }
            raw = giga.chat({"messages": [msg]}).choices[0].message.content.strip()

        match = re.search(r"\{.*\}", raw, re.DOTALL)
        if not match:
            return {"value": fallback_val, "source": "fallback"}

        res = json.loads(match.group(0))
        return {"value": float(res["value"]), "source": "gigachat"}
    except Exception as e:
        print(f"GigaChat vision error: {e}")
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