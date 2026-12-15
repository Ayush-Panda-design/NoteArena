import csv
import io
import zipfile
from pathlib import Path
from typing import Literal

import docx
import openpyxl
import pymupdf
from langchain_core.documents import Document
from lxml import etree

from app.cleaning import clean_prose, strip_repeated_headers_footers

SupportedFormat = Literal["pdf", "docx", "txt", "csv", "xlsx"]

_EXTENSION_MAP: dict[str, SupportedFormat] = {
    ".pdf": "pdf",
    ".docx": "docx",
    ".txt": "txt",
    ".csv": "csv",
    ".xlsx": "xlsx",
}

_MIN_TEXT_CHARS_FOR_OCR_CHECK = 20


class UnsupportedFileTypeError(ValueError):
    """Raised when an uploaded file has an unsupported extension or MIME type."""


def detect_format(filename: str, file_bytes: bytes | None = None) -> SupportedFormat:
    ext = Path(filename).suffix.lower()
    fmt = _EXTENSION_MAP.get(ext)
    if fmt is None:
        supported = ", ".join(sorted(_EXTENSION_MAP.keys()))
        raise UnsupportedFileTypeError(
            f"Unsupported file type '{ext or 'unknown'}'. Supported types: {supported}"
        )
    if file_bytes is not None:
        if fmt == "pdf" and not file_bytes.startswith(b"%PDF-"):
            raise UnsupportedFileTypeError("File content does not match PDF signature")
        if fmt in ("docx", "xlsx") and not file_bytes.startswith(b"PK\x03\x04"):
            raise UnsupportedFileTypeError(
                f"File content does not match {fmt.upper()} signature"
            )
        if fmt in ("txt", "csv") and b"\x00" in file_bytes[:4096]:
            raise UnsupportedFileTypeError(
                "Binary content is not allowed in text/CSV uploads"
            )
    return fmt


def load_pdf_pages(file_bytes: bytes, filename: str) -> tuple[list[Document], int]:
    """Load PDF with PyMuPDF, emitting one LangChain Document per page."""
    pdf_doc = pymupdf.open(stream=file_bytes, filetype="pdf")
    try:
        total_pages = pdf_doc.page_count
        raw_pages = [pdf_doc.load_page(i).get_text("text") for i in range(total_pages)]
    finally:
        pdf_doc.close()

    deduped_pages = strip_repeated_headers_footers(raw_pages)
    documents: list[Document] = []

    for idx, raw_text in enumerate(deduped_pages):
        cleaned = clean_prose(raw_text)
        needs_ocr = len(cleaned) < _MIN_TEXT_CHARS_FOR_OCR_CHECK
        documents.append(
            Document(
                page_content="" if needs_ocr else cleaned,
                metadata={
                    "source": filename,
                    "page": idx + 1,
                    "total_pages": total_pages,
                    "needs_ocr": needs_ocr,
                },
            )
        )

    return documents, max(total_pages, 1)


def load_docx_sections(file_bytes: bytes, filename: str) -> tuple[list[Document], int]:
    """Load DOCX grouped by heading-based sections (DOCX has no reliable page numbers)."""
    word_doc = docx.Document(io.BytesIO(file_bytes))
    sections: list[tuple[str, list[str]]] = []
    current_heading = "Document"
    current_paragraphs: list[str] = []

    for para in word_doc.paragraphs:
        text = para.text.strip()
        if not text:
            continue
        style_name = para.style.name if para.style else ""
        if style_name.startswith("Heading"):
            if current_paragraphs:
                sections.append((current_heading, current_paragraphs))
                current_paragraphs = []
            current_heading = text
        else:
            current_paragraphs.append(text)

    if current_paragraphs:
        sections.append((current_heading, current_paragraphs))

    documents: list[Document] = []
    for heading, paragraphs in sections:
        cleaned = clean_prose("\n\n".join(paragraphs))
        if not cleaned:
            continue
        documents.append(
            Document(
                page_content=cleaned,
                metadata={
                    "source": filename,
                    "page": 1,
                    "section": heading,
                    "citation_unit": "section",
                },
            )
        )

    return documents, max(len(documents), 1)


def load_txt_document(file_bytes: bytes, filename: str) -> tuple[list[Document], int]:
    """Load plain text file as a single cleaned LangChain Document."""
    try:
        text = file_bytes.decode("utf-8")
    except UnicodeDecodeError:
        text = file_bytes.decode("latin-1")

    cleaned = clean_prose(text)
    if not cleaned:
        return [], 1

    return [
        Document(
            page_content=cleaned,
            metadata={"source": filename, "page": 1},
        )
    ], 1


def _group_rows_into_documents(
    rows: list[list[str]],
    filename: str,
    sheet_name: str,
    max_chars: int,
) -> list[Document]:
    if not rows:
        return []

    headers = [cell.strip() for cell in rows[0]]
    data_rows = rows[1:] if len(rows) > 1 else rows

    formatted_rows: list[tuple[int, str]] = []
    for idx, row in enumerate(data_rows, start=1):
        pairs = []
        for col_idx, val in enumerate(row):
            col_name = headers[col_idx] if col_idx < len(headers) and headers[col_idx] else f"col_{col_idx + 1}"
            cleaned_val = str(val).strip()
            if cleaned_val:
                pairs.append(f"{col_name}: {cleaned_val}")
        if pairs:
            formatted_rows.append((idx, " | ".join(pairs)))

    if not formatted_rows:
        return []

    documents: list[Document] = []
    group_lines: list[str] = []
    group_start = formatted_rows[0][0]
    current_len = 0

    for row_num, row_text in formatted_rows:
        added_len = len(row_text) + (1 if group_lines else 0)
        if group_lines and current_len + added_len > max_chars:
            row_end = row_num - 1
            documents.append(
                Document(
                    page_content="\n".join(group_lines),
                    metadata={
                        "source": filename,
                        "page": 1,
                        "sheet": sheet_name,
                        "row_start": group_start,
                        "row_end": row_end,
                        "section": f"{sheet_name} (rows {group_start}-{row_end})",
                    },
                )
            )
            group_lines = [row_text]
            group_start = row_num
            current_len = len(row_text)
        else:
            group_lines.append(row_text)
            current_len += added_len

    if group_lines:
        row_end = formatted_rows[-1][0]
        documents.append(
            Document(
                page_content="\n".join(group_lines),
                metadata={
                    "source": filename,
                    "page": 1,
                    "sheet": sheet_name,
                    "row_start": group_start,
                    "row_end": row_end,
                    "section": f"{sheet_name} (rows {group_start}-{row_end})",
                },
            )
        )

    return documents


def _load_xlsx_with_lxml(file_bytes: bytes) -> list[tuple[str, list[list[str]]]]:
    """Fallback XLSX reader using zipfile + lxml when stdlib pyexpat is unavailable."""
    sheets: list[tuple[str, list[list[str]]]] = []
    with zipfile.ZipFile(io.BytesIO(file_bytes)) as zf:
        shared_strings: list[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            ss_root = etree.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in ss_root.findall(".//{*}si"):
                shared_strings.append("".join(t.text or "" for t in si.findall(".//{*}t")))

        wb_root = etree.fromstring(zf.read("xl/workbook.xml"))
        sheet_names = [
            el.attrib.get("name", f"Sheet{idx + 1}")
            for idx, el in enumerate(wb_root.findall(".//{*}sheet"))
        ]
        ws_paths = sorted(
            name for name in zf.namelist() if name.startswith("xl/worksheets/sheet") and name.endswith(".xml")
        )
        for idx, ws_path in enumerate(ws_paths):
            sheet_name = sheet_names[idx] if idx < len(sheet_names) else f"Sheet{idx + 1}"
            ws_root = etree.fromstring(zf.read(ws_path))
            rows: list[list[str]] = []
            for row_el in ws_root.findall(".//{*}row"):
                row_vals: list[str] = []
                for cell in row_el.findall("{*}c"):
                    cell_type = cell.attrib.get("t", "")
                    val_el = cell.find("{*}v")
                    inline_el = cell.find("{*}is")
                    if inline_el is not None:
                        val = "".join(t.text or "" for t in inline_el.findall(".//{*}t"))
                    elif val_el is not None and val_el.text is not None:
                        if cell_type == "s":
                            val = shared_strings[int(val_el.text)]
                        else:
                            val = val_el.text
                    else:
                        val = ""
                    row_vals.append(val)
                if any(v.strip() for v in row_vals):
                    rows.append(row_vals)
            sheets.append((sheet_name, rows))
    return sheets


def load_tabular_documents(
    file_bytes: bytes,
    filename: str,
    fmt: Literal["csv", "xlsx"],
    max_chars: int = 800,
) -> tuple[list[Document], int]:
    """Load CSV or XLSX into row-group aware Documents without ever splitting a row."""
    if fmt == "csv":
        try:
            text = file_bytes.decode("utf-8")
        except UnicodeDecodeError:
            text = file_bytes.decode("latin-1")
        reader = csv.reader(io.StringIO(text))
        rows = [row for row in reader if any(cell.strip() for cell in row)]
        docs = _group_rows_into_documents(rows, filename, "csv", max_chars)
        return docs, 1

    try:
        workbook = openpyxl.load_workbook(io.BytesIO(file_bytes), read_only=True, data_only=True)
        try:
            all_docs: list[Document] = []
            sheet_names = workbook.sheetnames
            for sheet_name in sheet_names:
                sheet = workbook[sheet_name]
                rows = [
                    ["" if cell is None else str(cell) for cell in row]
                    for row in sheet.iter_rows(values_only=True)
                    if any(cell is not None and str(cell).strip() for cell in row)
                ]
                all_docs.extend(
                    _group_rows_into_documents(rows, filename, sheet_name, max_chars)
                )
            return all_docs, max(len(sheet_names), 1)
        finally:
            workbook.close()
    except ImportError:
        sheets = _load_xlsx_with_lxml(file_bytes)
        all_docs = []
        for sheet_name, rows in sheets:
            all_docs.extend(
                _group_rows_into_documents(rows, filename, sheet_name, max_chars)
            )
        return all_docs, max(len(sheets), 1)


def load_document_pages(
    file_bytes: bytes,
    filename: str,
    fmt: SupportedFormat,
    max_tabular_chars: int = 800,
) -> tuple[list[Document], int]:
    """Dispatch to the appropriate format-specific LangChain document loader."""
    if fmt == "pdf":
        return load_pdf_pages(file_bytes, filename)
    if fmt == "docx":
        return load_docx_sections(file_bytes, filename)
    if fmt == "txt":
        return load_txt_document(file_bytes, filename)
    return load_tabular_documents(file_bytes, filename, fmt, max_chars=max_tabular_chars)
