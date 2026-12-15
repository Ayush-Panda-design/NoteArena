import asyncio
import logging
from typing import Protocol

from langchain_google_genai import GoogleGenerativeAIEmbeddings

from app.config import settings
from app.schemas import ChunkOut

logger = logging.getLogger(__name__)


class EmbedderProtocol(Protocol):
    def embed_documents(self, texts: list[str]) -> list[list[float]]: ...


class RotatingGeminiEmbedder:
    """Rotates across multiple Gemini API keys whenever a key fails or hits quota."""

    def __init__(self, api_keys: list[str], model: str) -> None:
        if not api_keys:
            raise RuntimeError(
                "GEMINI_API_KEY or GEMINI_API_KEYS is not configured in .env."
            )
        self._api_keys = api_keys
        self._model = model
        self._index = 0
        self._clients: dict[str, GoogleGenerativeAIEmbeddings] = {}

    def _get_client(self, key: str) -> GoogleGenerativeAIEmbeddings:
        client = self._clients.get(key)
        if client is None:
            client = GoogleGenerativeAIEmbeddings(
                model=self._model,
                google_api_key=key,
            )
            self._clients[key] = client
        return client

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        last_exc: Exception | None = None
        start = self._index % len(self._api_keys)

        for offset in range(len(self._api_keys)):
            idx = (start + offset) % len(self._api_keys)
            key = self._api_keys[idx]
            try:
                client = self._get_client(key)
                if self._model == "gemini-embedding-001":
                    result = client.embed_documents(
                        texts, output_dimensionality=settings.embedding_dimensions
                    )
                else:
                    result = client.embed_documents(texts)
                self._index = idx
                return result
            except Exception as exc:  # noqa: BLE001
                last_exc = exc
                next_idx = (idx + 1) % len(self._api_keys)
                self._index = next_idx
                logger.warning(
                    "Gemini embedding failed on key index %d, rotating to %d: %s",
                    idx,
                    next_idx,
                    exc,
                )

        assert last_exc is not None
        raise last_exc


def get_gemini_embedder() -> EmbedderProtocol:
    return RotatingGeminiEmbedder(
        api_keys=settings.get_gemini_api_keys(),
        model=settings.gemini_embedding_model,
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
