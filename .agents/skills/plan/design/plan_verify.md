# Python-as-Plan 前置防火墙系统设计

## 核心设计哲学

* **代码是唯一事实来源**：计划不需要与代码在逻辑上完全等价，但绝不能违背代码库的物理现实与私有约束；事实由可核验锚点证明。
* **Python 是唯一事实源**：计划用声明式 Python 表达，Markdown 只是导出产物，不反向编辑。
* **事前拦截优于事后修复**：AI 生成的计划往往长达数千字，人类无法逐行审查；在写第一行代码前就拦截不可行方案。
* **环境感知与规则锁**：AI 必须像资深工程师一样，在动手前“看清”项目的硬件资源边界和私有架构红线。
* **识别归模型，裁决归规则**：语义理解交给 LLM，BLOCK 与否由规则层按证据执行。

## 输入模型：JSON plan

计划文件位于 `.agents/plans/*.json`，只声明数据，不执行任意逻辑：

```json
{
  "goal": "...",
  "markdown": "# 给人看的完整计划正文",
  "meta": {},
  "claims": [
    {
      "id": "C1",
      "statement": "...",
      "evidence": [{"kind": "lines", "path": "src/foo.py", "start": 12, "quote": "def foo"}]
    }
  ]
}
```

- `Plan`：`goal` + `markdown` + `claims` + 可选 `meta`
- `Claim`：`id`、`statement`、`evidence` 列表、`needs_human`
- 证据按 `kind` 分派：`file` / `lines` / `contains` / `symbol` / `package`
- 路径必须是工作区内的相对路径，禁止绝对路径与 `..` 越界

## 验证器

- 语言：Python（pydantic + 标准库）；输入是 JSON，验证器不执行计划里的任意代码
- 解析：`Plan.model_validate_json` 读入 `.json`，pydantic 完成字段校验与证据分派
- 构造：按 `kind` discriminator 生成证据模型，不使用动态求值，不导入或运行计划文件
- 核对语义：
  - `File`：文件存在
  - `Lines`：文件存在、行号在范围内、`quote` 出现在指定行
  - `Contains` / `Symbol`：`quote` 出现在所引文件
  - `Package`：manifest 中存在该依赖且版本匹配
- 报告：`verdict`（`verified` / `confuse` / `block`）、逐条断言状态（`verified` / `hallucinated`）、推理可推进性与 `confusedBy`、`planHash`（canonical JSON 的 sha256 前 16 位）
- 不导出中间核验报告；机器直接处理 `.json` 计划
- 退出码：`0` 通过或 confuse、`1` block、`2` 输入或用法错误；stdout 只输出结果，stderr 只写 WARNING / ERROR

## Markdown 导出

- `Plan.markdown` 是给人看的完整计划正文，`verified` 与 `confuse` 都原样输出它，格式由计划决定
- 程序不附加核验表格、不写回 `.py`；`block` 不落盘，只通过退出码与 stderr 表达
- Markdown 是导出产物；修改请改 `.py` 后重新导出，不反向编辑 Markdown

## CLI

```bash
uv run python .agents/skills/plan/scripts/plan_cli.py verify --plan .agents/plans/xxx.py --out .agents/plans/xxx.md
# verify 是唯一入口；block 时不落盘
```

## 文件布局

- `.agents/skills/plan/scripts/plan_model.py`：pydantic 数据模型与证据类型
- `.agents/skills/plan/scripts/plan_core.py`：JSON 解析、证据核验与 Markdown 渲染
- `.agents/skills/plan/scripts/plan_cli.py`：命令行入口
- `.agents/skills/plan/tests/`：pytest 测试
- `.agents/plans/*.py`：Python 计划源；旧 Node.js 脚本已归档至 `.agents/deprecated/`

## 与前置防火墙三层能力的关系

- 本期最小闭环：事实锚点核验（代码是唯一事实来源）+ Markdown 导出
- 后续阶段：环境感知与资源评估、Policy as Code 私有红线（MCP 分发策略版本与代码库事实快照）、实例化检查清单与独立 LLM reviewer
- 语义意图识别由 LLM 按“规则 × 步骤”判断；程序只按证据裁决 BLOCK，生成带规则 ID、步骤 ID、证据与定向修复建议的结构化反馈

## 验收标准

1. pytest 覆盖解析、pydantic 校验、证据核验、渲染与 CLI 退出码
2. 证据全真 → `pass`；伪造路径、行号或引文 → `block`，退出码 `1`
3. `verified` 与 `confuse` 导出 Markdown，`block` 不落盘

## 预期收益

* **消除幻觉**：计划中的事实锚点必须真实存在，必须遵守项目物理边界
* **降低人类审查成本**：将长篇计划转为逐条证据的 Markdown 核验稿；后续由审查规则而非逐行阅读把关
* **提升 CI/CD 效率**：避免“AI 幻觉 -> 提交 -> CI 报错 -> 反馈给 AI -> AI 重新生成”的无效循环
