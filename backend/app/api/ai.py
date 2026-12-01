import logging
import sqlite3
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, File, HTTPException, Query, UploadFile

from ..ai.ai_service import generate_recommendation, parse_meter_image
from ..data import store
from ..data.ai_context import get_branch_ai_context, get_previous_meter_value


logger = logging.getLogger("uvicorn.error")
MAX_IMAGE_BYTES = 15 * 1024 * 1024


def recommend(
    branch_id: str,
    period: Annotated[str, Query(pattern=r"^[0-9]{4}-(0[1-9]|1[0-2])$")] = "2026-11",
    resource: Literal["electricity", "water", "heat", "gas"] | None = None,
):
    try:
        context = get_branch_ai_context(store.DB_PATH, branch_id, period, resource)
    except sqlite3.OperationalError as error:
        raise HTTPException(503, "Не удалось прочитать базу отделений") from error
    if context is None:
        return {"detail": "Аномалий по отделению за этот период не найдено"}
    result = generate_recommendation(context)
    logger.info("Recommendation branch=%s period=%s resource=%s source=%s", branch_id, period, context["resource"], result["source"])
    return result


def recognize(meter_id: str, file: Annotated[UploadFile, File()]):
    try:
        previous = get_previous_meter_value(store.DB_PATH, meter_id)
    except sqlite3.OperationalError as error:
        raise HTTPException(503, "Не удалось прочитать базу счётчиков") from error
    if previous is None:
        raise HTTPException(404, "Счётчик не найден")
    media_type = (file.content_type or "").lower()
    if media_type and media_type != "application/octet-stream" and not media_type.startswith("image/"):
        raise HTTPException(415, "Ожидается изображение счётчика")
    image = file.file.read(MAX_IMAGE_BYTES + 1)
    if not image:
        raise HTTPException(422, "Файл изображения пуст")
    if len(image) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "Изображение превышает 15 МиБ")
    filename = Path((file.filename or "meter.jpg").replace("\\", "/")).name or "meter.jpg"
    if not image.startswith((b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n")):
        raise HTTPException(415, "Загрузите фотографию JPEG или PNG.")
    result = parse_meter_image(image, filename=filename, prev_value=previous)
    logger.info("Meter recognition meter=%s source=%s", meter_id, result["source"])
    return result


def build_router(*, read, recognize_access):
    router = APIRouter(prefix="/api", tags=["ИИ"])
    router.add_api_route("/branches/{branch_id}/recommendation", recommend, methods=["GET"], dependencies=[read])
    router.add_api_route("/meters/{meter_id}/recognize", recognize, methods=["POST"], dependencies=[recognize_access])
    return router
