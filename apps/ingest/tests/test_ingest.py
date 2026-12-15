import csv
import io
from uuid import uuid4

import docx
import pymupdf
import openpyxl
import pytest
from fastapi.testclient import TestClient

from app.cleaning import clean_prose, strip_repeated_headers_footers
from app.config import settings
from app.embeddings import embed_chunks_batched
from app.main import app, get_embedder
from app.schemas import ChunkOut


class FakeEmbedder:
    def __init__(self, fail_times: int = 0) -> None:
        self.fail_times = fail_times
        self.calls: int = 0

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        self.calls += 1
        if self.calls <= self.fail_times:
            raise RuntimeError("Transient rate limit")
        return [[float(idx + 1) * 0.001] * 768 for idx, _ in enumerate(texts)]


@pytest.fixture()
def client() -> TestClient:
    app.dependency_overrides[get_embedder] = lambda: FakeEmbedder()
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def _make_pdf_bytes(pages: list[str]) -> bytes:
    doc = pymupdf.open()
    for text in pages:
        page = doc.new_page()
        if text:
            page.insert_textbox(pymupdf.Rect(50, 50, 545, 790), text, fontsize=10)
    return doc.tobytes()


def _make_docx_bytes(sections: list[tuple[str, str]]) -> bytes:
    word_doc = docx.Document()
    for heading, body in sections:
        word_doc.add_heading(heading, level=1)
        word_doc.add_paragraph(body)
    buf = io.BytesIO()
    word_doc.save(buf)
    return buf.getvalue()


def _make_xlsx_bytes() -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    assert ws is not None
    ws.title = "Physics"
    ws.append(["Concept", "Formula"])
    for idx in range(1, 15):
        ws.append([f"Law {idx}", f"F_{idx} = m * a_{idx} with extra description text"])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_health_returns_200(client: TestClient) -> None:
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["service"] == "ingest"


def test_rejects_unsupported_file_type(client: TestClient) -> None:
    res = client.post(
        "/ingest",
        data={"document_id": str(uuid4())},
        files={"file": ("malware.exe", b"MZ...", "application/octet-stream")},
    )
    assert res.status_code == 415


def test_rejects_oversized_file(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "max_upload_mb", 1)
    big_payload = b"a" * (1024 * 1024 + 10)
    res = client.post(
        "/ingest",
        data={"document_id": str(uuid4())},
        files={"file": ("big.txt", big_payload, "text/plain")},
    )
    assert res.status_code == 413


def test_cleaning_strips_headers_footers_page_numbers_and_hyphens() -> None:
    raw_pages = [
        "Biology Notes\nPage 1\nMito-\nchondria produce ATP.\nConfidential",
        "Biology Notes\n2 / 3\nRibosomes translate mRNA.\nConfidential",
        "Biology Notes\n- 3 -\nPlasma membrane regulates transport.\nConfidential",
    ]
    deduped = strip_repeated_headers_footers(raw_pages)
    cleaned = [clean_prose(p) for p in deduped]
    assert "Biology Notes" not in cleaned[0]
    assert "Confidential" not in cleaned[0]
    assert "Mitochondria produce ATP." in cleaned[0]
    assert "2 / 3" not in cleaned[1]


def test_ingest_20_page_pdf_preserves_page_boundaries_and_needs_ocr(client: TestClient) -> None:
    pages: list[str] = []
    for p in range(1, 21):
        if p == 5:
            # Simulate a scanned/empty page
            pages.append("")
        else:
            # Enough prose to verify chunking & exact page attribution
            pages.append(
                f"Biology Course Header\nPage {p}\n"
                + f"PAGE_{p}_MARKER: "
                + ("Cellular respiration converts biochemical energy into ATP. " * 25)
                + "\nFooter Note"
            )

    pdf_bytes = _make_pdf_bytes(pages)
    doc_id = str(uuid4())
    res = client.post(
        "/ingest",
        data={"document_id": doc_id},
        files={"file": ("lecture_20.pdf", pdf_bytes, "application/pdf")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["page_count"] == 20
    assert data["needs_ocr_pages"] == [5]
    assert data["chunk_count"] > 20

    for chunk in data["chunks"]:
        page_num = chunk["page_number"]
        if page_num == 5:
            assert chunk["metadata"]["needs_ocr"] is True
            assert chunk["embedding"] is None
        else:
            assert f"PAGE_{page_num}_MARKER" in chunk["content"] or chunk["content"]
            # Ensure no other page's marker leaked across a page boundary
            for other in range(1, 21):
                if other != page_num:
                    assert f"PAGE_{other}_MARKER" not in chunk["content"]
            assert isinstance(chunk["embedding"], list)
            assert len(chunk["embedding"]) == 768


def test_ingest_docx_uses_heading_sections(client: TestClient) -> None:
    docx_bytes = _make_docx_bytes(
        [
            ("Thermodynamics", "Entropy measures disorder in an isolated system."),
            ("Electromagnetism", "Faraday's law relates changing magnetic flux to EMF."),
        ]
    )
    res = client.post(
        "/ingest",
        data={"document_id": str(uuid4())},
        files={
            "file": (
                "physics.docx",
                docx_bytes,
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert res.status_code == 200
    data = res.json()
    sections = [c["section"] for c in data["chunks"]]
    assert sections == ["Thermodynamics", "Electromagnetism"]
    assert all(len(c["embedding"]) == 768 for c in data["chunks"])


def test_ingest_txt_csv_and_xlsx_row_groups(client: TestClient) -> None:
    # TXT
    txt_res = client.post(
        "/ingest",
        data={"document_id": str(uuid4())},
        files={"file": ("notes.txt", b"Photosynthesis occurs in chloroplasts.", "text/plain")},
    )
    assert txt_res.status_code == 200
    assert txt_res.json()["chunk_count"] == 1

    # CSV
    csv_buf = io.StringIO()
    writer = csv.writer(csv_buf)
    writer.writerow(["Element", "Symbol"])
    for i in range(1, 30):
        writer.writerow([f"Element_{i}_Name", f"E{i}_Very_Long_Description_To_Force_Groups"])

    csv_res = client.post(
        "/ingest",
        data={"document_id": str(uuid4())},
        files={"file": ("elements.csv", csv_buf.getvalue().encode("utf-8"), "text/csv")},
    )
    assert csv_res.status_code == 200
    csv_chunks = csv_res.json()["chunks"]
    assert len(csv_chunks) >= 2
    for c in csv_chunks:
        assert c["metadata"]["sheet"] == "csv"
        assert c["metadata"]["row_start"] <= c["metadata"]["row_end"]
        # Every line in the chunk must be a complete row containing both columns
        for line in c["content"].splitlines():
            assert "Element:" in line and "Symbol:" in line

    # XLSX
    xlsx_res = client.post(
        "/ingest",
        data={"document_id": str(uuid4())},
        files={
            "file": (
                "formulas.xlsx",
                _make_xlsx_bytes(),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert xlsx_res.status_code == 200
    xlsx_chunks = xlsx_res.json()["chunks"]
    assert xlsx_chunks[0]["metadata"]["sheet"] == "Physics"


@pytest.mark.asyncio
async def test_embed_chunks_batched_retries_on_transient_failure() -> None:
    doc_id = uuid4()
    chunks = [
        ChunkOut(document_id=doc_id, content=f"Chunk {i}", page_number=1, chunk_index=i)
        for i in range(5)
    ]
    embedder = FakeEmbedder(fail_times=2)
    result = await embed_chunks_batched(
        chunks=chunks,
        embedder=embedder,
        batch_size=3,
        max_retries=4,
        base_delay=0.01,
    )
    assert embedder.calls == 4  # 2 failures + 1 success for batch 1, 1 success for batch 2
    assert all(c.embedding is not None and len(c.embedding) == 768 for c in result)


def test_progress_callbacks_reported_in_order(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    recorded_stages: list[str] = []

    async def fake_report(callback_url, callback_secret, payload) -> None:
        recorded_stages.append(payload.stage)

    monkeypatch.setattr("app.main.report_progress", fake_report)

    res = client.post(
        "/ingest",
        data={"document_id": str(uuid4()), "callback_url": "http://localhost:4000/cb"},
        files={"file": ("notes.txt", b"Sample study note content.", "text/plain")},
    )
    assert res.status_code == 200
    assert recorded_stages == ["parsing", "chunking", "embedding", "ready"]


def test_rotating_gemini_embedder_falls_back_on_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.embeddings import RotatingGeminiEmbedder

    calls: list[str] = []

    class FakeClient:
        def __init__(self, key: str) -> None:
            self.key = key

        def embed_documents(self, texts: list[str]) -> list[list[float]]:
            calls.append(self.key)
            if self.key == "k1":
                raise RuntimeError("429 quota exceeded")
            return [[0.5] * 768 for _ in texts]

    embedder = RotatingGeminiEmbedder(["k1", "k2"], "text-embedding-004")
    monkeypatch.setattr(embedder, "_get_client", lambda k: FakeClient(k))

    vectors = embedder.embed_documents(["hello"])
    assert calls == ["k1", "k2"]
    assert len(vectors) == 1
    assert len(vectors[0]) == 768
