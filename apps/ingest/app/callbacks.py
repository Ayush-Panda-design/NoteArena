import logging
import httpx

from app.schemas import ProgressCallbackPayload

logger = logging.getLogger(__name__)


async def report_progress(
    callback_url: str | None,
    callback_secret: str | None,
    payload: ProgressCallbackPayload,
) -> None:
    """Send non-fatal stage progress update to the API service."""
    if not callback_url:
        return

    headers: dict[str, str] = {"Content-Type": "application/json"}
    if callback_secret:
        headers["X-Ingest-Secret"] = callback_secret

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            await client.post(
                callback_url,
                json=payload.model_dump(mode="json"),
                headers=headers,
            )
    except Exception as exc:  # noqa: BLE001
        logger.warning("Progress callback to %s failed: %s", callback_url, exc)
