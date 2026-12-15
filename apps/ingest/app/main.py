from datetime import datetime, timezone
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.schemas import HealthResponse

app = FastAPI(title="NoteArena Ingest Service", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.api_origin],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health", response_model=HealthResponse, status_code=200)
async def health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        service="ingest",
        timestamp=datetime.now(timezone.utc).isoformat(),
    )
