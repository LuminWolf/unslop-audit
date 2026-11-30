"""plan 核心逻辑：证据核验、三态裁决与 Markdown 渲染（标准库 + pydantic）。

只读仓库；计划是结构化数据，不执行任何计划代码。文件访问与解析在 plan_source.py。
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

from plan_model import Plan
from plan_source import normalized, read_target, resolve_target
from policy import NoOpEvaluator, PolicyEvaluator, build_request


def check_evidence(
    claim_index: int, index: int, evidence: Any, cache: dict[Path, str | None]
) -> dict[str, Any]:
    base: dict[str, Any] = {
        "claimIndex": claim_index,
        "index": index,
        **evidence.model_dump(),
    }
    kind = base["kind"]

    def fail(code: str, message: str) -> dict[str, Any]:
        return {**base, "ok": False, "code": code, "message": message}

    def passed() -> dict[str, Any]:
        return {**base, "ok": True, "code": None, "message": None}

    if kind == "package":
        manifest = evidence.manifest
        full = resolve_target(manifest)
        if full is None:
            return fail("E_EVIDENCE_PATH", "清单路径非法或越界")
        text = read_target(full, cache)
        if text is None:
            return fail("E_EVIDENCE_FILE_MISSING", f"找不到清单文件: {manifest}")
        try:
            data = json.loads(text)
        except Exception:
            return fail("E_MANIFEST_INVALID", "清单文件不是合法 JSON")
        deps = {**(data.get("dependencies") or {}), **(data.get("devDependencies") or {})}
        if evidence.name not in deps:
            return fail("E_PACKAGE_MISSING", f"清单中不存在依赖: {evidence.name}")
        if evidence.version is not None and evidence.version not in str(deps[evidence.name]):
            return fail("E_PACKAGE_VERSION_MISMATCH", f"依赖版本不含 {evidence.version}")
        return passed()

    full = resolve_target(base["path"])
    if full is None:
        return fail("E_EVIDENCE_PATH", "证据路径必须是工作区内的相对路径")
    text = read_target(full, cache)
    if text is None:
        return fail("E_EVIDENCE_FILE_MISSING", f"找不到文件: {base['path']}")
    if kind == "file":
        return passed()

    if kind == "lines":
        lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
        start = evidence.start
        end = evidence.end if evidence.end is not None else start
        if end > len(lines):
            return fail("E_EVIDENCE_LINE_RANGE", f"行号超出范围: {start}-{end}，文件共 {len(lines)} 行")
        if evidence.quote is not None:
            slice_text = normalized("\n".join(lines[start - 1 : end]))
            if normalized(evidence.quote) not in slice_text:
                return fail("E_EVIDENCE_QUOTE_MISMATCH", "指定行范围内找不到 quote")
        return passed()

    haystack = text if kind == "symbol" else normalized(text)
    needle = evidence.quote.strip() if kind == "symbol" else normalized(evidence.quote)
    if needle not in haystack:
        return fail("E_EVIDENCE_QUOTE_MISMATCH", "文件中找不到 quote")
    return passed()


def plan_hash(plan: Plan) -> str:
    payload = {
        "goal": plan.goal,
        "claims": [{"statement": claim.statement, "evidence": []} for claim in plan.claims],
    }
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]


def verify_plan(
    plan: Plan, label: str, evaluator: PolicyEvaluator | None = None
) -> dict[str, Any]:
    active_evaluator = evaluator or NoOpEvaluator()
    blockers: list[dict[str, Any]] = []
    results: list[dict[str, Any]] = []
    cache: dict[Path, str | None] = {}
    evidence_count = 0

    for claim_index, claim in enumerate(plan.claims):
        evidence = list(claim.evidence)
        checks = [check_evidence(claim_index, index, item, cache) for index, item in enumerate(evidence)]
        evidence_count += len(checks)
        failed = [check for check in checks if not check["ok"]]
        for check in failed:
            blockers.append(
                {
                    "kind": "evidence",
                    "id": check["code"],
                    "stepId": claim.id,
                    "claimIndex": claim_index,
                    "evidence": {
                        "path": check.get("path"),
                        "start": check.get("start"),
                        "end": check.get("end"),
                        "quote": check.get("quote"),
                    },
                    "message": check["message"],
                }
            )
        results.append(
            {
                "claimIndex": claim_index,
                "id": claim.id,
                "statement": claim.statement,
                "status": "failed" if failed else "verified",
                "needsHuman": claim.needs_human,
                "checks": checks,
            }
        )

    blockers.extend(active_evaluator.evaluate(build_request(plan)))

    failed_claims = [item["claimIndex"] for item in results if item["status"] == "failed"]
    confused_claims = [item["claimIndex"] for item in results if item["needsHuman"]]
    if blockers:
        verdict = "block"
        reasoning_status = "blocked"
    elif confused_claims:
        verdict = "confuse"
        reasoning_status = "needs-human"
    else:
        verdict = "verified"
        reasoning_status = "continuable"
    return {
        "tool": "plan-gate/python",
        "mode": "declarative-python",
        "source": label,
        "planHash": plan_hash(plan),
        "verdict": verdict,
        "claims": results,
        "blockers": blockers,
        "warnings": [],
        "reasoning": {
            "status": reasoning_status,
            "blockedBy": failed_claims,
            "confusedBy": confused_claims,
        },
        "checked": {"claims": len(results), "evidence": evidence_count},
    }


def render_plan(plan: Plan) -> str:
    """导出计划自带的 Markdown；程序不附加核验内容。"""
    return plan.markdown
