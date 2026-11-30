"""计划源解析与文件访问：读入 JSON 计划、解析工作区路径、读取被引用的文件。"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

from plan_model import Plan

ROOT = Path.cwd().resolve()


class InputError(Exception):
    pass


def is_text(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip())


def read_source(label: str) -> str:
    try:
        if label == "-":
            return sys.stdin.read()
        return Path(label).read_text(encoding="utf-8")
    except Exception as error:
        raise InputError(f"E_IO_PLAN: {error}") from error


def emit(text: str, out: str | None) -> None:
    if out:
        path = Path(out)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return
    sys.stdout.write(text)


def parse_plan(source: str, label: str) -> Plan:
    """把 JSON 文本解析为 Plan；解析与字段校验都交给 pydantic。"""
    try:
        return Plan.model_validate_json(source)
    except (ValueError, TypeError) as error:
        raise InputError(f"E_PLAN_JSON: {error}") from error


def resolve_target(value: Any) -> Path | None:
    if not is_text(value):
        return None
    full = (ROOT / value).resolve()
    return full if full != ROOT and full.is_relative_to(ROOT) else None


def normalized(text: str) -> str:
    lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    return "\n".join(line.strip() for line in lines if line.strip())


def read_target(path: Path, cache: dict[Path, str | None]) -> str | None:
    if path not in cache:
        try:
            cache[path] = path.read_text(encoding="utf-8")
        except Exception:
            cache[path] = None
    return cache[path]
