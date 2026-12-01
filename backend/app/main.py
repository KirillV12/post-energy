from fastapi import FastAPI

from .api.ai import router as ai_router

app = FastAPI(title="Энергоэффективность ОПС")
app.include_router(ai_router)
