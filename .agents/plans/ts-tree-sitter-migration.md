# Python 审计器迁移到 TypeScript tree-sitter 计划

## 1. 背景与已确认决策

- 现状：`src/unslop_audit/`（Python，约 2800 行）提供 53 条文本规则、`emoji-as-icon` 兜底、7 条 HTML DOM/CSS 级联结构规则，以及 JSON/CSV/`--fail-on` CLI；`src/slop-audit/` 是独立的 oxlint JS 插件（29 条规则）。
- 目标：去掉 Python 运行时依赖，审计能力由 TypeScript + 原生 `tree-sitter` npm 包承担。
- 已确认决策：
  1. 扩展现有 workspace 包 `src/slop-audit/`，新增审计 CLI 与核心库；oxlint 插件入口及行为保持不变。
  2. 使用原生 `tree-sitter` npm 绑定及 `tree-sitter-typescript` / `tree-sitter-html` / `tree-sitter-css` grammar 包，不使用 WASM。
  3. 首轮完整对齐 Python 版行为，不裁剪规则。
  4. 语言无关的测试数据保留原位；Python 源码、Python 测试、Python 脚本和 Python 专属配置移入 `deprecated/`（该目录已被 gitignore）。

## 2. 总体设计

### 2.1 包结构

在 `src/slop-audit/` 内新增（插件现有文件不改动）：

```text
src/slop-audit/
  src/
    index.ts                 # oxlint 插件入口，保持原样
    rules/index.ts           # 插件规则，保持原样
    helpers/rules.ts         # 插件辅助函数，保持原样
    audit/
      types.ts               # Severity / Dimension / Finding / AuditReport / Rule / Matcher
      context.ts             # 颜色、网格、文案守卫谓词（移植 context.py）
      matching.ts            # Matcher / ClassMatcher / mask_comments（移植 matching.py）
      rules.ts               # 53 条规则表（移植 rules.py）
      view.ts                # ScanView、偏移映射、行号换算（移植 types.py + scan.py 的映射部分）
      tsx-ast.ts             # TSX/JSX tree-sitter AST 视图（移植 tsx.py）
      html-dom.ts            # HTML tree-sitter DOM（移植 html_dom.py）
      css-cascade.ts         # CSS tree-sitter 解析与最小级联（移植 css_cascade.py）
      dom-rules.ts           # 7 条 DOM/CSS 结构规则（移植 dom_rules.py）
      scan.ts                # 文件收集、规则执行、emoji 兜底（移植 scan.py）
      report.ts              # JSON / CSV / 摘要 / ZERO-FINDING COVERAGE（移植 reporting.py）
      cli.ts                 # CLI 入口与退出码（移植 cli.py + ai_ui_audit.py）
  tests/
    rules.test.ts            # 现有插件测试
    audit/*.test.ts          # Vitest 审计测试
```

`package.json` 新增 `bin`（如 `slop-audit`）与 `audit` 脚本；`tsconfig.json` 纳入新目录。根 `package.json` 的 `audit` / `lint:slop` 改为调用该 CLI，不再调用 `uv run python`。

### 2.2 扫描管线

1. `collectFiles(target)`：后缀集合与 `SKIP_DIRS` 与 Python 版一致（11 种后缀、10 个跳过目录），单文件直接返回，目录递归、去重、排序。
2. 视图构造：
   - `.tsx` / `.jsx`：`tsx-ast.ts` 用 TSX grammar 生成 AST 视图；解析失败按 stderr WARNING 回退文本视图（保持 Python 版行为）。
   - 其他后缀：文本视图，`maskComments` 等长屏蔽注释，恒等偏移映射。
   - `.js` / `.ts` 保持 Python 版文本路径，不用 AST，避免行为漂移。
   - `.vue` / `.svelte` / `.scss` / `.less`：文本路径，无 AST。
3. 规则执行：每条规则的匹配器在视图上取命中区间，转源偏移并按 `(rule.name, sourceStart, sourceEnd)` 去重；行号取源文件 1-based 行号，`context` 截断规则与 Python 一致。单条 matcher 异常只记 WARNING，不中断文件。
4. `emoji-as-icon`：按源文件行聚合，独立于规则表。
5. `.html` / `.htm` 额外执行 `dom-rules.ts`：HTML DOM + 最小 CSS 级联（内联 > ID > 类 > 元素、源码顺序、`!important`、有限继承）；结构分析失败只记日志，不影响文本发现。

### 2.3 tree-sitter 映射要点

- 用探针脚本先确认 Node 绑定的 `startIndex` / `endIndex` 与 JS 字符串索引的关系（是否 UTF-16 code unit），再决定是否像 `tsx.py` 那样维护 byte map；所有行号断言以源文件为准。
- TSX AST 视图保留三类内容，与 Python 版一致：UI 文本与 `<style>` 原文保留、其余 JS/TS 等长空格屏蔽、注释等长屏蔽；虚拟片段（class 属性、`prop: value;` CSS 声明、界面文本）追加到视图尾部并映射到产生它的 AST 节点起点。
- 表达式解析复用 `tsx.py` 的保守策略：字符串/模板字面量、本文件 `const` 标识符、`cx|clsx|classnames|cn|classNames` 调用、数组、二元 `+`、括号/JSX 表达式、三元与逻辑运算取分支并集；成员表达式、props、import 绑定、函数调用结果跳过。
- style 对象：camelCase 转 kebab-case，spacing/height 类数字的 `13` 补 `px`（`0` 除外），每个 `pair` 生成独立虚拟片段。
- HTML/CSS grammar 节点名与字段先用探针确认，再实现提取；CSS 解析失败回退正则，与 Python 版一致。
- 明确不做：媒体查询、伪类/伪元素、层叠层、复杂选择器、变量展开、布局计算、真实渲染/对比度采样、类型感知。

### 2.4 规则与报告兼容

- 规则表字段 `name / matchers / dimension / severity / message / suggestion` 与 Python 一致；严重级别 `low|medium|high|critical`，维度顺序与中文标签不变。
- Python `re` 正则逐条翻译为 JS `RegExp`：显式处理 `IGNORECASE`、Unicode、行锚点差异；每条规则用现有 HTML/TSX fixture 验证命中与不命中。
- JSON 字段：`scannedFiles / totalFindings / byDimension / bySeverity / findings`（保持 Python JSON 键名，具体以 `reporting.py` 为准，避免下游破坏）；finding 字段与 CSV 列 `path,line,problem,fix` 不变。
- `--json` 时 stdout 仅 JSON；摘要、WARNING、PASS/FAIL 全部走 stderr。`--fail-on`：`low < medium < high < critical`，命中 ≥ 阈值退出码 2，无命中退出码 0；无可扫描文件退出码 1。`--fix-hints` 接受但忽略。
- 零命中摘要 `ZERO-FINDING COVERAGE` 的信息项与 Python 版一致。

### 2.5 旧资产处置

保留（语言无关，测试继续引用）：
- `tests/sample_clean.html`、`tests/sample_slop.html`
- `tests/unittests/*/case.html`、`case.tsx`
- `tests/shared/cases/*.json`

移入 `deprecated/`（Python 专属）：
- `src/unslop_audit/` 整个目录
- `ai_ui_audit.py`
- `tests/*.py`、`tests/unittests/*.py`（内容翻译为 Vitest 测试后归档）
- `tests/compare_impeccable.py`
- Python 配置文件：按项目规范，环境配置文件只给出参考 `mv` 命令，由用户执行

### 2.6 测试迁移

- `tests/integration.test.ts`：移植 `test_integration.py`，覆盖整页样本、CLI JSON 纯净性、CSV、`--fail-on` 退出码、行号。
- `tests/audit/rules.test.ts`：移植 `test_ai_ui_audit.py` 的 HTML/CSS 片段用例、TSX fixture 用例与反例，规则命中逐条对齐。
- `tests/audit/shared.test.ts`：移植 `test_shared_rules.py`，读取 `tests/shared/cases/*.json`。
- 复用现有 fixture 路径，不复制测试数据；断言数量与用例分类（positive / allowed / gap / overreach / dead）与 Python 版对应。

## 3. 阶段划分（逐阶段人工批准）

| 阶段 | 内容 | 验收 |
| --- | --- | --- |
| P0 规划 | 本计划与状态文件 | 人工批准 |
| P1 探针 | 临时脚本确认 tree-sitter Node grammar 节点名、偏移语义 | 探针输出记录到状态文件 |
| P2 代码 | 新增 `src/audit/*`、CLI、package 配置；移动旧 Python 资产 | 类型检查通过 |
| P3 依赖 | 由用户执行 `pnpm install` 安装 tree-sitter 依赖 | 安装成功 |
| P4 测试 | 移植 Vitest 测试并运行 | 全部用例通过，与 Python 基线一致 |
| P5 静态分析 | oxlint / tsc | 无新增错误 |
| P6 文档 | 更新 README 的入口、命令与能力表 | 人工批准 |

## 4. 风险与对策

| 风险 | 对策 |
| --- | --- |
| Node tree-sitter 索引与 Python 字符/字节偏移语义不同 | P1 探针确认；视图统一以源文件字符偏移与行号为准，fixture 断言行号 |
| grammar 包版本与 `tree-sitter` runtime ABI 不匹配 | 安装时用兼容版本范围，锁定在 lockfile；先做最小解析冒烟 |
| 正则翻译引入行为差异 | 逐条规则用现有正反例验证；不擅自收紧或放宽规则边界 |
| oxlint 插件与新 CLI 重复报告 | 插件入口与配置完全不变；两套输出独立，不做汇总 |
| 环境配置需人工操作 | 只输出参考 `mv` 命令，不代为执行 |
| 测试数据被误移动 | 明确白名单保留，移动前核对文件列表 |
