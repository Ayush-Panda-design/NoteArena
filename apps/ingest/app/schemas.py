from typing import Any, Literal
from uuid import UUID
from pydantic import BaseModel, Field


IngestStage = Literal["parsing", "chunking", "embedding", "ready", "failed"]


class HealthResponse(BaseModel):
    status: Literal["ok"]
    service: str
    timestamp: str


class ProgressCallbackPayload(BaseModel):
    document_id: UUID
    status: Literal["processing", "ready", "failed"]
    stage: IngestStage
    page_count: int = 0
    chunk_count: int = 0
    error: str | None = None


class ChunkOut(BaseModel):
    document_id: UUID
    content: str
    page_number: int = Field(ge=1)
    section: str | None = None
    chunk_index: int = Field(ge=0)
    embedding: list[float] | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class IngestResponse(BaseModel):
    document_id: UUID
    filename: str
    page_count: int = Field(ge=1)
    chunk_count: int = Field(ge=0)
    needs_ocr_pages: list[int] = Field(default_factory=list)
    chunks: list[ChunkOut]
