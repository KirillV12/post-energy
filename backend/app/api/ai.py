import sqlite3
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, File, HTTPException, Query, UploadFile

from ..ai.ai_service import generate_recommendation, parse_meter_image
from ..data.ai_context import DATABASE_PATH, get_branch_ai_context, get_previous_meter_value


router = APIRouter(prefix="/api", tags=["ИИ"])
MAX_IMAGE_BYTES = 15 * 1024 * 1024


@router.get("/branches/{branch_id}/recommendation")
def recommend(
    branch_id: str,
    period: Annotated[str, Query(pattern=r"^[0-9]{4}-(0[1-9]|1[0-2])$")] = "2026-11",
):
    try:
        context = get_branch_ai_context(DATABASE_PATH, branch_id, period)
    except sqlite3.OperationalError as error:
        raise HTTPException(503, "Не удалось прочитать базу отделений") from error
    if context is None:
        return {"detail": "Аномалий по отделению за этот период не найдено"}
    return generate_recommendation(context)


@router.post("/meters/{meter_id}/recognize")
def recognize(meter_id: str, file: Annotated[UploadFile, File()]):
    try:
        previous = get_previous_meter_value(DATABASE_PATH, meter_id)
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
    return parse_meter_image(image, filename=filename, prev_value=previous)
