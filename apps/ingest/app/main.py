import asyncio
from datetime import datetime, timezone
from uuid import UUID

from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from app.callbacks import report_progress
from app.chunking import chunk_documents
from app.config import settings
from app.embeddings import EmbedderProtocol, embed_chunks_batched, get_gemini_embedder
from app.loaders import UnsupportedFileTypeError, detect_format, load_document_pages
from app.schemas import HealthResponse, IngestResponse, ProgressCallbackPayload
from app.storage import persist_chunks_sync

app = FastAPI(title="NoteArena Ingest Service", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.api_origin],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_embedder() -> EmbedderProtocol:
    return get_gemini_embedder()


@app.get("/health", response_model=HealthResponse, status_code=200)
async def health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        service="ingest",
        timestamp=datetime.now(timezone.utc).isoformat(),
    )


@app.post("/ingest", response_model=IngestResponse, status_code=200)
async def ingest_document(
    file: UploadFile = File(...),
    document_id: UUID = Form(...),
    callback_url: str | None = Form(default=None),
    callback_secret: str | None = Form(default=None),
    persist: bool = Form(default=False),
    embedder: EmbedderProtocol = Depends(get_embedder),
) -> IngestResponse:
    filename = file.filename or "upload"

    file_bytes = await file.read()
    max_bytes = settings.max_upload_mb * 1024 * 1024
    if len(file_bytes) > max_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds maximum allowed size of {settings.max_upload_mb} MB",
        )

    try:
        fmt = detect_format(filename, file_bytes)
    except UnsupportedFileTypeError as exc:
        raise HTTPException(status_code=415, detail=str(exc)) from exc

    try:
        await report_progress(
            callback_url,
            callback_secret,
            ProgressCallbackPayload(
                document_id=document_id,
                status="processing",
                stage="parsing",
            ),
        )
        docs, page_count = load_document_pages(
            file_bytes=file_bytes,
            filename=filename,
            fmt=fmt,
            max_tabular_chars=settings.chunk_size,
        )

        await report_progress(
            callback_url,
            callback_secret,
            ProgressCallbackPayload(
                document_id=document_id,
                status="processing",
                stage="chunking",
                page_count=page_count,
            ),
        )
        chunks = chunk_documents(
            docs=docs,
            fmt=fmt,
            document_id=document_id,
            chunk_size=settings.chunk_size,
            chunk_overlap=settings.chunk_overlap,
        )

        await report_progress(
            callback_url,
            callback_secret,
            ProgressCallbackPayload(
                document_id=document_id,
                status="processing",
                stage="embedding",
                page_count=page_count,
                chunk_count=len(chunks),
            ),
        )
        chunks = await embed_chunks_batched(
            chunks=chunks,
            embedder=embedder,
            batch_size=settings.embedding_batch_size,
        )

        if persist:
            await asyncio.to_thread(
                persist_chunks_sync,
                settings.database_url,
                document_id,
                page_count,
                chunks,
            )

        needs_ocr_pages = sorted(
            {
                chunk.page_number
                for chunk in chunks
                if chunk.metadata.get("needs_ocr") is True
            }
        )

        await report_progress(
            callback_url,
            callback_secret,
            ProgressCallbackPayload(
                document_id=document_id,
                status="ready",
                stage="ready",
                page_count=page_count,
                chunk_count=len(chunks),
            ),
        )

        return IngestResponse(
            document_id=document_id,
            filename=filename,
            page_count=page_count,
            chunk_count=len(chunks),
            needs_ocr_pages=needs_ocr_pages,
            chunks=chunks,
        )
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        await report_progress(
            callback_url,
            callback_secret,
            ProgressCallbackPayload(
                document_id=document_id,
                status="failed",
                stage="failed",
                error=str(exc),
            ),
        )
        raise HTTPException(status_code=500, detail=f"Ingestion failed: {exc}") from exc
