import json
from uuid import UUID
import psycopg

from app.schemas import ChunkOut


def persist_chunks_sync(
    database_url: str,
    document_id: UUID,
    page_count: int,
    chunks: list[ChunkOut],
) -> None:
    """Persist chunk rows (with pgvector embeddings) and mark document ready."""
    with psycopg.connect(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "DELETE FROM chunks WHERE document_id = %s",
                (str(document_id),),
            )
            for chunk in chunks:
                vector_literal = (
                    "[" + ",".join(f"{v:.8f}" for v in chunk.embedding) + "]"
                    if chunk.embedding is not None
                    else None
                )
                cur.execute(
                    """
                    INSERT INTO chunks (
                        document_id, content, page_number, section,
                        chunk_index, embedding, metadata
                    )
                    VALUES (%s, %s, %s, %s, %s, %s::vector, %s::jsonb)
                    """,
                    (
                        str(chunk.document_id),
                        chunk.content,
                        chunk.page_number,
                        chunk.section,
                        chunk.chunk_index,
                        vector_literal,
                        json.dumps(chunk.metadata),
                    ),
                )
            cur.execute(
                """
                UPDATE documents
                SET page_count = %s, status = 'ready'
                WHERE id = %s
                """,
                (page_count, str(document_id)),
            )
        conn.commit()
