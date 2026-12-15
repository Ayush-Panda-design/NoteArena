from uuid import UUID
from langchain_core.documents import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter

from app.loaders import SupportedFormat
from app.schemas import ChunkOut


def chunk_documents(
    docs: list[Document],
    fmt: SupportedFormat,
    document_id: UUID,
    chunk_size: int = 800,
    chunk_overlap: int = 100,
) -> list[ChunkOut]:
    """Split documents into chunks without ever crossing page or section boundaries."""
    chunks: list[ChunkOut] = []
    chunk_index = 0

    if fmt in ("csv", "xlsx"):
        for doc in docs:
            chunks.append(
                ChunkOut(
                    document_id=document_id,
                    content=doc.page_content,
                    page_number=int(doc.metadata.get("page", 1)),
                    section=doc.metadata.get("section"),
                    chunk_index=chunk_index,
                    metadata=dict(doc.metadata),
                )
            )
            chunk_index += 1
        return chunks

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        separators=["\n\n", "\n", ". ", " ", ""],
    )

    for doc in docs:
        page_number = int(doc.metadata.get("page", 1))
        section = doc.metadata.get("section")
        base_meta = dict(doc.metadata)

        if base_meta.get("needs_ocr"):
            chunks.append(
                ChunkOut(
                    document_id=document_id,
                    content="",
                    page_number=page_number,
                    section=section,
                    chunk_index=chunk_index,
                    metadata=base_meta,
                )
            )
            chunk_index += 1
            continue

        split_docs = splitter.split_documents([doc])
        for split_doc in split_docs:
            text = split_doc.page_content.strip()
            if not text:
                continue
            chunks.append(
                ChunkOut(
                    document_id=document_id,
                    content=text,
                    page_number=page_number,
                    section=section,
                    chunk_index=chunk_index,
                    metadata=dict(split_doc.metadata),
                )
            )
            chunk_index += 1

    return chunks
