import re
from collections import Counter

_PAGE_NUMBER_LINE_RE = re.compile(
    r"^\s*(?:page\s+\d+(?:\s*(?:of|/)\s*\d+)?|\d+\s*/\s*\d+|-\s*\d+\s*-|\d{1,4})\s*$",
    re.IGNORECASE,
)
_HYPHEN_BREAK_RE = re.compile(r"([A-Za-z])-\s*\n\s*([A-Za-z])")
_MULTI_SPACE_RE = re.compile(r"[ \t\f\v]+")
_MULTI_NEWLINE_RE = re.compile(r"\n{3,}")


def fix_hyphenated_breaks(text: str) -> str:
    """Rejoin words split across line breaks with a trailing hyphen."""
    return _HYPHEN_BREAK_RE.sub(r"\1\2", text)


def normalize_whitespace(text: str) -> str:
    """Normalize line endings, collapse horizontal spaces, and trim excess blank lines."""
    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = [_MULTI_SPACE_RE.sub(" ", line).strip() for line in normalized.split("\n")]
    joined = "\n".join(lines)
    return _MULTI_NEWLINE_RE.sub("\n\n", joined).strip()


def strip_page_numbers(text: str) -> str:
    """Remove standalone page number lines at the top or bottom of a page."""
    lines = text.splitlines()
    if not lines:
        return ""

    # Trim leading/trailing page number lines
    while lines and (not lines[0].strip() or _PAGE_NUMBER_LINE_RE.match(lines[0])):
        lines.pop(0)
    while lines and (not lines[-1].strip() or _PAGE_NUMBER_LINE_RE.match(lines[-1])):
        lines.pop()

    return "\n".join(lines)


def strip_repeated_headers_footers(pages_text: list[str]) -> list[str]:
    """Remove lines that repeat as headers or footers across >= 50% of pages."""
    if len(pages_text) < 3:
        return pages_text

    first_lines: Counter[str] = Counter()
    last_lines: Counter[str] = Counter()
    split_pages: list[list[str]] = []

    for page in pages_text:
        non_empty = [line.strip() for line in page.splitlines() if line.strip()]
        split_pages.append(non_empty)
        if non_empty:
            first_lines[non_empty[0]] += 1
            last_lines[non_empty[-1]] += 1

    threshold = max(2, len(pages_text) // 2 + (len(pages_text) % 2))
    repeated_headers = {
        line for line, count in first_lines.items() if count >= threshold and len(line) <= 120
    }
    repeated_footers = {
        line for line, count in last_lines.items() if count >= threshold and len(line) <= 120
    }

    cleaned_pages: list[str] = []
    for lines in split_pages:
        if lines and lines[0] in repeated_headers:
            lines = lines[1:]
        if lines and lines[-1] in repeated_footers:
            lines = lines[:-1]
        cleaned_pages.append("\n".join(lines))

    return cleaned_pages


def clean_prose(text: str) -> str:
    """Clean extracted prose by removing page numbers, hyphen breaks, and noisy whitespace."""
    without_nums = strip_page_numbers(text)
    unhyphenated = fix_hyphenated_breaks(without_nums)
    return normalize_whitespace(unhyphenated)
