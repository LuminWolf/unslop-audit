# 实现 .agents/skills/plan

> 本计划由 plan 技能自身撰写并核验——用工具规划工具本身。计划源是 JSON，证据指向本技能代码。

## 目标

建立一套「AI 写 JSON 计划、机器核验、人类看 Markdown」的前置规划技能：计划源是声明式 JSON，核验通过后导出计划自带的 Markdown 终版给人类审核。

## 架构

`JSON 计划 → pydantic model_validate_json → 证据核验 → 策略评估器 → blockers → 三态裁决 → Markdown`

## 模块职责

- `plan_model.py`：pydantic v2 数据模型。`Plan(goal, markdown, claims)`，`Claim(needs_human)`，五种证据按 `kind` discriminator 分派。
- `plan_core.py`：JSON 解析、路径边界、证据核验、planHash、统一 blockers、三态裁决、`render_plan` 原样导出。
- `policy.py`：`PolicyEvaluator` 协议，`NoOpEvaluator` 基线与 `CedarEvaluator` 内核，附 `build_request`。
- `plan_cli.py`：唯一入口 `verify`，参数、I/O、退出码，默认启用 Cedar。
- `tests/`：pytest 覆盖解析、字段校验、证据核验、三态、导出时机与 Cedar 红线。
- `SKILL.md` / `design/plan_verify.md`：规范与设计稿。
- `.agents/policies/*.cedar`：Cedar 策略源文件，独立版本化。

## 三态语义

- `verified`：blockers 为空且无 `needs_human` → 导出 Markdown，退出码 `0`
- `confuse`：存在 `needs_human` 断言 → 不算错误，正常导出，退出码 `0`
- `block`：存在 blocker（证据失效或 Cedar deny）→ 不落盘，退出码 `1`，AI 重写

## 关键约束

- 不使用 `eval` / AST 解释器；pydantic 直接读 JSON
- 不导出中间核验报告；机器直接处理 JSON
- 导出的 Markdown 就是计划里的 `markdown` 字段，程序不附加任何内容
- 路径必须工作区内相对，`resolve()` + `is_relative_to()`
- Cedar 进程内调用，无 server

## 验收标准

pytest 全绿；证据全真 `verified`、伪造证据 `block`、`needs_human` 为 `confuse`；Cedar 支付模块红线 `block` 且带 policy ID；`block` 不落盘。