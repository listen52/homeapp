from typing import Iterable


def pack_tags(values: Iterable[str] | str | None) -> str:
    if values is None:
        return ""
    if isinstance(values, str):
        return values
    return ",".join(v.strip() for v in values if v and v.strip())


def unpack_tags(value: str | None) -> list[str]:
    if not value:
        return []
    return [item for item in (part.strip() for part in value.split(",")) if item]


def normalize_text(value: str | None) -> str:
    return (value or "").strip().lower()
