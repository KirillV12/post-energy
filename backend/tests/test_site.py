import os
from io import BytesIO
import tempfile
import unittest
from datetime import date
from decimal import Decimal
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from openpyxl import load_workbook

from backend.app import main
from backend.app.api import ai
from backend.app.data import store


class December2026(date):
    @classmethod
    def today(cls):
        return cls(2026, 12, 1)


class SiteTest(unittest.TestCase):
    def test_demo_workflows(self):
        self.addCleanup(patch.stopall)
        patch.object(main, "demo_mode", True).start()
        patch.object(main, "secure_cookie", False).start()
        patch.object(main, "date", December2026).start()
        patch.object(store, "date", December2026).start()
        patch.dict(os.environ, {"GIGACHAT_CREDENTIALS": ""}).start()

        with tempfile.TemporaryDirectory() as folder, patch.object(store, "DB_PATH", Path(folder) / "test.sqlite"):
            with TestClient(main.app) as client:
                self.exercise(client)
            with TestClient(main.app) as client:
                client.post("/api/session", json={"role": "admin"}).raise_for_status()
                state = client.get("/api/state").json()
                self.assertEqual(len(state["readings"]), 1621)
                self.assertEqual(list(state["fieldValues"]["105005"].values()), ["Плоская"])
                self.assertTrue(any(task["title"] == "Контрольная поверка" and task["status"] == "Выполнено"
                                    for task in state["tasks"]))

    def exercise(self, client):
        def request(method, path, status=200, **kwargs):
            result = client.request(method, path, **kwargs)
            self.assertEqual(result.status_code, status, result.text)
            return result.json() if result.content else None

        self.assertEqual(request("GET", "/api/health")["branches"], 45)
        request("GET", "/api/state", 401)
        request("POST", "/api/session", json={"role": "admin"})
        state = request("GET", "/api/state")
        self.assertEqual(len(state["readings"]), 1620)
        self.assertEqual(len(state["alerts"]), 5)
        self.assertEqual(len(request("GET", "/api/branches?limit=3&offset=2")), 3)
        alert = next(item for item in state["alerts"] if item["branchId"] == "105005")
        self.assertEqual(alert["savings"], 1262.28)
        plan = request("GET", "/api/branches/OPS-105005/recommendation?period=2026-11&resource=water")
        self.assertEqual((plan["source"], plan["monthly_savings_rub"]), ("fallback", 631.14))
        for path in (
            "/api/branches/OPS-105005/recommendation?period=2026-10&resource=water",
            "/api/branches/OPS-105005/recommendation?period=2026-11&resource=electricity",
            "/api/branches/OPS-105037/recommendation?period=2026-11&resource=water",
        ):
            self.assertIn("detail", request("GET", path))
        for role in ("employee", "manager", "operations", "auditor", "admin"):
            self.assertEqual(request("POST", "/api/session", json={"role": role})["role"], role)
            if role == "auditor":
                request("POST", "/api/fields", 403, json={"label": "Недоступно", "type": "text"})
                request("POST", "/api/readings", 403, json=[])
        response = client.post("/api/export/xlsx", json={"rows": [["Индекс", "Площадь"], ["105005", 83], ["=1+1", None]]})
        self.assertEqual(response.status_code, 200)
        with BytesIO(response.content) as exported:
            workbook = load_workbook(exported)
            self.assertEqual(workbook.active["A2"].value, "105005")
            self.assertEqual(workbook.active["B2"].value, 83)
            self.assertEqual(workbook.active["A3"].data_type, "s")

        request("POST", "/api/fields", 201, json={"label": "Тип крыши", "type": "text"})
        request("POST", "/api/equipment", 201, json={"name": "Тестовый обогреватель"})
        field = request("GET", "/api/state")["fields"][0]["id"]
        request("PUT", f"/api/branches/105005/fields/{field}", json={"value": "Плоская"})
        request("PUT", "/api/branches/105005/equipment", json=["Тестовый обогреватель"])
        request("POST", "/api/tasks", 201, json={
            "meterId": "105005-water", "title": "Контрольная поверка", "due": "2026-12-05",
        })
        task = next(item for item in request("GET", "/api/state")["tasks"]
                    if item["title"] == "Контрольная поверка")
        request("PATCH", f"/api/tasks/{task['id']}", json={"status": "Выполнено"})

        meter = next(item for item in state["meters"] if item["id"] == "105005-water")
        tariff = {"regionCode": "77", "resource": "water", "month": "2026-12", "rate": "100.01"}
        request("POST", "/api/tariffs", 201, json=tariff)
        entry = {**meter, "month": "2026-12", "value": str(Decimal(str(meter["value"])) + 1)}
        request("POST", "/api/readings", 422, json=[entry, entry])
        self.assertEqual(len(request("GET", "/api/state")["readings"]), 1620)
        request("POST", "/api/readings", 201, json=[entry])
        usage = request("GET", "/api/monthly-usage?period=2026-12&resource=water")
        self.assertEqual(usage[0]["cost_rub"], 100.01)
        request("POST", "/api/tariffs", 409, json=tariff)

        request("POST", "/api/session", json={"role": "employee"})
        request("POST", "/api/fields", 403, json={"label": "Запрещено", "type": "text"})
        request("PATCH", f"/api/tasks/{task['id']}", 403, json={"status": "План"})
        fallback = request("POST", "/api/meters/105005-water/recognize", files={"file": ("meter.jpg", b"\xff\xd8\xffdemo", "image/jpeg")})
        self.assertEqual(fallback["source"], "fallback")
        with patch.object(ai, "parse_meter_image", return_value={"source": "gigachat", "value": 1345.75}):
            photo = request("POST", "/api/meters/105005-water/recognize", files={"file": ("meter.jpg", b"\xff\xd8\xffdemo", "image/jpeg")})
        self.assertEqual(photo["value"], 1345.75)
        request("POST", "/api/meters/105005-water/recognize", 415, files={"file": ("meter.txt", b"demo", "text/plain")})
        request("DELETE", "/api/session", 204)
        request("GET", "/api/state", 401)

    def test_password_mode(self):
        with (
            tempfile.TemporaryDirectory() as folder,
            patch.object(store, "DB_PATH", Path(folder) / "test.sqlite"),
            patch.object(main, "demo_mode", False),
            patch.object(main, "secure_cookie", True),
            patch.dict(main.passwords, {"employee": "example-password", "admin": ""}),
            TestClient(main.app, base_url="https://testserver") as client,
        ):
            self.assertEqual(client.post("/api/session", json={"role": "admin"}).status_code, 401)
            self.assertEqual(client.post("/api/session", json={"role": "employee", "password": "wrong"}).status_code, 401)
            response = client.post("/api/session", json={"role": "employee", "password": "example-password"})
            self.assertEqual(response.status_code, 200)
            self.assertIn("Secure", response.headers["set-cookie"])
            self.assertEqual(client.get("/api/session").json()["role"], "employee")
