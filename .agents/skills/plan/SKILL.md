---
name: plan
description: plan 规范
---

# Plan 编写规范

## 工作流

AI 只写 JSON 计划，人类只看导出的 Markdown。

1. AI 在 `.agents/plans/` 下写声明式 `.json` 计划，这是唯一事实源。
2. 用 `verify` 核验证据锚点，导出核验稿 Markdown 供人类审核。
3. 修改只改 `.json` 再重新导出；Markdown 是导出产物，不反向编辑。
4. 审核通过后才能进入实现阶段。

## 目录

- `.agents/plans/*.json` : JSON 计划源
- `.agents/plans/*.md` : 导出的 Markdown，供人类审核
- `.agents/plans/status/` : 规划当前执行状态
- `.agents/skills/plan/scripts/plan_model.py` : 声明式数据模型（pydantic BaseModel）
- `.agents/skills/plan/scripts/plan_source.py` : 计划源解析、路径与文件访问
- `.agents/skills/plan/scripts/plan_core.py` : 证据核验、三态裁决与 Markdown 渲染
- `.agents/skills/plan/scripts/plan_cli.py` : 命令行入口
- `.agents/skills/plan/tests/` : pytest 测试
- `.agents/skills/plan/example/` : 参考例子计划（JSON 源 + Markdown 终版）
- `.agents/skills/plan/design/plan_verify.md` : 设计稿

## JSON 计划形态

只声明数据，不执行任意逻辑：

```json
{
  "goal": "...",
  "markdown": "# 给人看的完整计划正文",
  "claims": [
    {
      "id": "C1",
      "statement": "...",
      "evidence": [{"kind": "lines", "path": "src/foo.py", "start": 12, "quote": "def foo"}]
    }
  ]
}
```

证据 `kind` 取 `file` / `lines` / `contains` / `symbol` / `package`，字段见 `plan_model.py`。路径必须是工作区内的相对路径。

## 核验与导出

`verify` 只读仓库，逐条核对证据：文件存在、行号在范围内、引文出现在所引文件。断言可用 `needs_human=True` 标记需要人类提供信息。

核验结果分三态：`verified`（全部通过）、`confuse`（存在 needs_human 断言，需人类补充信息）、`block`（存在幻觉断言）。`block` 优先于 `confuse`。

`verified` 与 `confuse` 都把 `Plan.markdown` 原样导出为终版，退出码 `0`；`block` 不落盘，退出码 `1`，由 AI 重写。程序不附加核验表格，不写回源文件。

机器直接处理 `.json` 计划，不导出中间核验报告。

## 命令

在工作区根目录执行：

```bash
uv run python .agents/skills/plan/scripts/plan_cli.py verify --plan .agents/plans/xxx.json --out .agents/plans/xxx.md
uv run python -m pytest .agents/skills/plan/tests -q
```

`--plan -` 从 stdin 读取。退出码：`0` 通过或 confuse、`1` block、`2` 输入或用法错误。stdout 只输出结果，stderr 只写 WARNING / ERROR。

## 参考例子

`.agents/skills/plan/example/implement-plan-skill.json` 是一份由本技能自身撰写并核验通过的示例计划，`.md` 是导出的终版。写新计划时照它的形状：`goal`、给人类看的 `markdown`、`claims` 及每条断言的证据。
