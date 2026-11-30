"""可插拔策略裁决器：NoOp 基线与 Cedar 内核实现。"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Protocol

from plan_model import Plan

DEFAULT_POLICY_DIR = Path.cwd().resolve() / ".agents/policies"


class PolicyEvaluator(Protocol):
    def evaluate(self, request: dict[str, Any]) -> list[dict[str, Any]]:
        """返回 blockers；空列表表示策略放行。"""
        ...


class NoOpEvaluator:
    def evaluate(self, request: dict[str, Any]) -> list[dict[str, Any]]:
        return []


def build_request(plan: Plan) -> dict[str, Any]:
    """把计划证据里的路径转成 Cedar 请求。

    模块标签目前由路径关键词推导，后续由检索层提供。
    """
    entities: list[dict[str, Any]] = []
    requests: list[dict[str, Any]] = []
    seen: set[str] = set()
    for claim in plan.claims:
        for evidence in claim.evidence:
            path = getattr(evidence, "path", None)
            if not isinstance(path, str) or path in seen:
                continue
            seen.add(path)
            is_policy_file = path.startswith(".agents/policies/") or path.endswith(".cedar")
            tags = ["payment"] if "payment" in path.lower() and not is_policy_file else []
            entities.append(
                {
                    "uid": {"__entity": {"type": "Resource", "id": path}},
                    "attrs": {"tags": tags},
                    "parents": [],
                }
            )
            requests.append(
                {
                    "principal": 'Agent::"planner"',
                    "action": 'Action::"modify"',
                    "resource": f'Resource::"{path}"',
                    "context": {},
                    "correlation_id": claim.id or path,
                }
            )
    return {"entities": entities, "requests": requests}


class CedarEvaluator:
    def __init__(self, policy_dir: Path | None = None) -> None:
        self.policy_dir = policy_dir or DEFAULT_POLICY_DIR

    def evaluate(self, request: dict[str, Any]) -> list[dict[str, Any]]:
        from cedarpy import Decision, is_authorized

        paths = sorted(self.policy_dir.glob("*.cedar"))
        if not paths:
            return []
        policies = "\n".join(path.read_text(encoding="utf-8") for path in paths)
        entities = request.get("entities", [])
        blockers: list[dict[str, Any]] = []
        for auth_request in request.get("requests", []):
            result = is_authorized(auth_request, policies, entities)
            if result.decision != Decision.Deny:
                continue
            reasons = list(result.diagnostics.reasons)
            if not reasons:
                continue
            annotation = result.diagnostics.id_annotations_by_reason
            ids = [annotation.get(reason, reason) for reason in reasons]
            blockers.append(
                {
                    "kind": "policy",
                    "id": ",".join(ids),
                    "stepId": auth_request.get("correlation_id"),
                    "claimIndex": None,
                    "evidence": auth_request.get("resource"),
                    "message": "Cedar 策略拒绝该步骤",
                }
            )
        return blockers
