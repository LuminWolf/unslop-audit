"""plan 技能正式测试：JSON 解析、pydantic 校验、三态核验、导出时机与 CLI 退出码。"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest
from pydantic import ValidationError

SKILL_DIR = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = SKILL_DIR / "scripts"
ROOT = SKILL_DIR.parents[2]
sys.path.insert(0, str(SCRIPTS_DIR))

import plan_core as core  # noqa: E402
import plan_source as src  # noqa: E402
from plan_model import Claim, File, Lines, Plan  # noqa: E402
from policy import CedarEvaluator, NoOpEvaluator, build_request  # noqa: E402


@pytest.fixture(autouse=True)
def _repo_root(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.chdir(ROOT)
    original = src.ROOT
    src.ROOT = ROOT
    yield
    src.ROOT = original


def test_parse_plan_builds_models() -> None:
    source = '''{
      "goal": "目标",
      "markdown": "# 目标",
      "claims": [
        {
          "id": "C1",
          "statement": "声明",
          "evidence": [{"kind": "lines", "path": "AGENTS.md", "start": 5, "quote": "人类批准才能执行"}]
        }
      ]
    }'''
    plan = src.parse_plan(source, "inline")
    assert isinstance(plan, Plan)
    assert plan.goal == "目标"
    assert plan.markdown == "# 目标"
    assert plan.claims[0].id == "C1"
    assert isinstance(plan.claims[0].evidence[0], Lines)


def test_parse_plan_rejects_invalid_json() -> None:
    with pytest.raises(src.InputError, match="E_PLAN_JSON"):
        src.parse_plan("{not json", "inline")


def test_parse_plan_rejects_unknown_kind() -> None:
    source = '''{
      "goal": "x",
      "markdown": "# x",
      "claims": [
        {"statement": "x", "evidence": [{"kind": "unknown", "path": "AGENTS.md"}]}
      ]
    }'''
    with pytest.raises(src.InputError, match="E_PLAN_JSON"):
        src.parse_plan(source, "inline")


def test_pydantic_validates_fields() -> None:
    with pytest.raises(ValidationError):
        Lines(path="AGENTS.md", start=0)
    with pytest.raises(ValidationError):
        Lines(path="AGENTS.md", start=5, end=2)
    with pytest.raises(ValidationError):
        Claim(statement="x")
    with pytest.raises(ValidationError):
        Plan(goal="x")


def test_verify_plan_verified() -> None:
    plan = Plan(
        goal="验收",
        markdown="# 验收",
        claims=[
            Claim(
                id="C1",
                statement="AGENTS.md 有批准条款",
                evidence=[Lines(path="AGENTS.md", start=5, quote="人类批准才能执行")],
            ),
            Claim(id="C2", statement="README 存在", evidence=[File(path="README.md")]),
        ],
    )
    report = core.verify_plan(plan, "inline")
    assert report["verdict"] == "verified"
    assert report["reasoning"]["status"] == "continuable"
    assert all(item["status"] == "verified" for item in report["claims"])


def test_verify_plan_block() -> None:
    plan = Plan(
        goal="验收",
        markdown="# 验收",
        claims=[Claim(statement="假路径", evidence=[Lines(path="no/such/file.py", start=1)])],
    )
    report = core.verify_plan(plan, "inline")
    assert report["verdict"] == "block"
    assert report["reasoning"]["blockedBy"] == [0]


def test_verify_plan_confuse() -> None:
    plan = Plan(
        goal="验收",
        markdown="# 验收",
        claims=[Claim(id="C1", statement="数据库类型需要人类确认", needs_human=True)],
    )
    report = core.verify_plan(plan, "inline")
    assert report["verdict"] == "confuse"
    assert report["reasoning"]["confusedBy"] == [0]


def test_block_takes_priority_over_confuse() -> None:
    plan = Plan(
        goal="验收",
        markdown="# 验收",
        claims=[
            Claim(statement="需要人类", needs_human=True),
            Claim(statement="假路径", evidence=[Lines(path="no/such/file.py", start=1)]),
        ],
    )
    report = core.verify_plan(plan, "inline")
    assert report["verdict"] == "block"


def test_resolve_target_rejects_traversal() -> None:
    assert src.resolve_target("../AGENTS.md") is None
    assert src.resolve_target("/etc/passwd") is None
    assert src.resolve_target("AGENTS.md") is not None


def test_render_outputs_plan_markdown() -> None:
    markdown = "# 验收\n由计划自带"
    plan = Plan(
        goal="验收",
        markdown=markdown,
        claims=[Claim(statement="声明", evidence=[File(path="README.md")])],
    )
    assert core.render_plan(plan) == markdown


def _run_cli(plan_file: Path, out: Path | None = None) -> subprocess.CompletedProcess[str]:
    argv = [sys.executable, str(SCRIPTS_DIR / "plan_cli.py"), "verify", "--plan", str(plan_file)]
    if out is not None:
        argv.extend(["--out", str(out)])
    return subprocess.run(argv, cwd=ROOT, capture_output=True, text=True)


def _write_verified_plan(tmp_path: Path) -> Path:
    plan_file = tmp_path / "plan.json"
    plan_file.write_text(
        '{"goal": "验收", "markdown": "# 自包含计划", '
        '"claims": [{"statement": "README 存在", "evidence": [{"kind": "file", "path": "README.md"}]}]}',
        encoding="utf-8",
    )
    return plan_file


def test_cli_verified_exports(tmp_path: Path) -> None:
    plan_file = _write_verified_plan(tmp_path)
    out = tmp_path / "out.md"
    result = _run_cli(plan_file, out)
    assert result.returncode == 0
    assert out.read_text(encoding="utf-8") == "# 自包含计划"


def test_cli_block_does_not_export(tmp_path: Path) -> None:
    plan_file = tmp_path / "block.json"
    plan_file.write_text(
        '{"goal": "x", "markdown": "# x", "claims": [{"statement": "假", '
        '"evidence": [{"kind": "lines", "path": "no/such/file.py", "start": 1}]}]}',
        encoding="utf-8",
    )
    out = tmp_path / "out.md"
    result = _run_cli(plan_file, out)
    assert result.returncode == 1
    assert not out.exists()
    assert "打回重写" in result.stderr


def test_cli_confuse_exports(tmp_path: Path) -> None:
    plan_file = tmp_path / "confuse.json"
    plan_file.write_text(
        '{"goal": "x", "markdown": "# 需要你确认", '
        '"claims": [{"statement": "数据库类型?", "needs_human": true}]}',
        encoding="utf-8",
    )
    out = tmp_path / "out.md"
    result = _run_cli(plan_file, out)
    assert result.returncode == 0
    assert out.read_text(encoding="utf-8") == "# 需要你确认"


def test_cli_rejects_json_flag(tmp_path: Path) -> None:
    plan_file = _write_verified_plan(tmp_path)
    result = subprocess.run(
        [
            sys.executable,
            str(SCRIPTS_DIR / "plan_cli.py"),
            "verify",
            "--plan",
            str(plan_file),
            "--json",
            "x.json",
        ],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 2
    assert "unrecognized arguments" in result.stderr


def test_noop_evaluator_returns_empty() -> None:
    assert NoOpEvaluator().evaluate({"entities": [], "requests": []}) == []


def test_cedar_evaluator_denies_payment(tmp_path: Path) -> None:
    (tmp_path / "redline.cedar").write_text(
        '@id("allow-default")\n'
        'permit(principal, action, resource);\n'
        '@id("no-payment-modification")\n'
        'forbid(principal, action == Action::"modify", resource)\n'
        'when { resource.tags.contains("payment") };\n',
        encoding="utf-8",
    )
    plan = Plan(
        goal="验收",
        markdown="# 验收",
        claims=[Claim(id="C1", statement="修改支付模块", evidence=[File(path="src/payment.py")])],
    )
    blockers = CedarEvaluator(policy_dir=tmp_path).evaluate(build_request(plan))
    assert any(
        blocker["kind"] == "policy" and blocker["id"] == "no-payment-modification"
        for blocker in blockers
    )


def test_cli_cedar_redline_blocks(tmp_path: Path) -> None:
    plan_file = tmp_path / "redline.json"
    plan_file.write_text(
        '{"goal": "x", "markdown": "# x", "claims": [{"id": "C1", "statement": "修改支付模块", '
        '"evidence": [{"kind": "file", "path": "src/payment.py"}]}]}',
        encoding="utf-8",
    )
    out = tmp_path / "out.md"
    result = _run_cli(plan_file, out)
    assert result.returncode == 1
    assert not out.exists()
