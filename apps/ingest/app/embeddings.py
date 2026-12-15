import asyncio
import logging
from typing import Protocol

from langchain_google_genai import GoogleGenerativeAIEmbeddings

from app.config import settings
from app.schemas import ChunkOut

logger = logging.getLogger(__name__)


class EmbedderProtocol(Protocol):
    def embed_documents(self, texts: list[str]) -> list[list[float]]: ...


def get_gemini_embedder() -> EmbedderProtocol:
    if not settings.gemini_api_key:
        raise RuntimeError(
            "GEMINI_API_KEY is not configured. Set it in .env before embedding."
        )
    return GoogleGenerativeAIEmbeddings(
        model=settings.gemini_embedding_model,
        google_api_key=settings.gemini_api_key,
    )


async def _embed_batch_with_retry(
    embedder: EmbedderProtocol,
    texts: list[str],
    max_retries: int,
    base_delay: float,
) -> list[list[float]]:
    last_exc: Exception | None = None
    for attempt in range(max_retries):
        try:
            return await asyncio.to_thread(embedder.embed_documents, texts)
        except Exception as exc:  # noqa: BLE001
            last_exc = exc
            if attempt == max_retries - 1:
                break
            delay = base_delay * (2**attempt)
            logger.warning(
                "Embedding batch failed (attempt %d/%d), retrying in %.2fs: %s",
                attempt + 1,
                max_retries,
                delay,
                exc,
            )
            await asyncio.sleep(delay)

    assert last_exc is not None
    raise last_exc


async def embed_chunks_batched(
    chunks: list[ChunkOut],
    embedder: EmbedderProtocol,
    batch_size: int = 32,
    max_retries: int = 4,
    base_delay: float = 0.5,
) -> list[ChunkOut]:
    """Embed all non-empty chunks in batches with exponential backoff retry."""
    embeddable_indices = [
        idx for idx, chunk in enumerate(chunks) if chunk.content.strip()
    ]
    if not embeddable_indices:
        return chunks

    for start in range(0, len(embeddable_indices), batch_size):
        batch_indices = embeddable_indices[start : start + batch_size]
        batch_texts = [chunks[i].content for i in batch_indices]
        vectors = await _embed_batch_with_retry(
            embedder=embedder,
            texts=batch_texts,
            max_retries=max_retries,
            base_delay=base_delay,
        )
        if len(vectors) != len(batch_indices):
            raise RuntimeError(
                f"Expected {len(batch_indices)} embeddings, got {len(vectors)}"
            )
        for idx, vector in zip(batch_indices, vectors, strict=True):
            chunks[idx].embedding = vector

    return chunks
