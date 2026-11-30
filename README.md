# unslop-audit

这是一套 **SKILL 第 2 步 Audit 的粗粒度预筛器 / CI 门禁**，全部由 TypeScript 实现，运行时只需要 Node.js / pnpm，不需要 Python。

以下内容靠静态文本扫描做不到，仍需要人或上层流程：

- Step 1 渲染截图判断、Step 3 heavy/light/no slop 的程度判断、Step 4 的 Direction 五行
  （Product / Character / World / Moments / Signature）与"停下来等用户确认方向"
- Step 5–8 的九 pass **顺序修复语义**、渲染复查、报告、story video
- Checklist 的语义项：one bright element / quiet chrome / clear idea、accent 4.5:1 对比度、
  nested radius 计算、table row states、hero 整体构图、chart hierarchy、focus ring、
  signature detail、template check

## 两套工具与分工

仓库里有两个独立入口，输出互不汇总（TSX 类名与文案规则存在部分重叠，不作为重复计数依据）：

| 入口 | 实现 | 覆盖 | 典型用途 |
| --- | --- | --- | --- |
| TypeScript 审计器 `pnpm audit` | `src/slop-audit/src/audit/` | HTML/CSS/JS/TS/JSX/TSX/Vue/Svelte 文本与 DOM 计算样式 | 全量预筛、CI 门禁、中文文案与手写 CSS |
| oxlint 插件 `@luminwolf/slop-audit` | `src/slop-audit/src/` | JS/TS/JSX/TSX 的 AST | 编辑器/CI 里即时提示 Tailwind 类名与英文 slop 文案 |

两者在同一个 workspace 包中，但入口和输出相互独立：审计器产出 JSON/CSV 与退出码，插件由 oxlint 输出诊断，不做跨工具汇总。

oxlint 插件只访问 JSXAttribute / JSXText / `cx|clsx|classnames|cn|classNames` 调用，不读 `.css` 文件，也不支持 HTML/Vue/Svelte 自定义解析器。**零告警只代表 JSX 里没有 Tailwind 类名和英文 slop 文案，不代表页面干净。**

## 命令速查

```bash
pnpm install                        # 安装 TypeScript / tree-sitter 原生依赖
pnpm build                          # 构建插件与审计 CLI 的 dist（加载插件前必须先跑）
pnpm test                           # 插件与审计器的 Vitest 单测
pnpm lint                           # 只对插件子包跑 oxlint，加载 .oxlintrc.json 的 slop 规则
pnpm audit <路径>                   # TypeScript tree-sitter 全量审计（HTML/CSS/JS/TS ...）
pnpm lint:slop <路径>               # 先 pnpm lint，再全量审计
```

`pnpm lint` 范围仅限 `src/slop-audit`，不要用它判断业务页面是否干净。审计 CLI 也构建到 `dist`，首次使用或改动源码后先 `pnpm build`。

## TypeScript 审计器

```bash
pnpm audit tests/sample_clean.html --json --csv NUL --fail-on low
```

常用参数：

- `--json`：stdout 只输出 JSON 报告，摘要走 stderr，便于机器解析。
- `--csv PATH`：逐条问题写 CSV
- `--fail-on low|medium|high|critical`：达到该严重级别即返回退出码 2，用于 CI 门禁；未达标返回 0。
- `--fix-hints`：已废弃，修复建议始终写入 CSV。

支持的文件后缀：`.html`、`.htm`、`.css`、`.scss`、`.less`、`.jsx`、`.tsx`、`.js`、`.ts`、`.vue`、`.svelte`；传目录时递归扫描并跳过 `node_modules`、`.git`、`dist` 等常见目录（见 `src/slop-audit/src/audit/scan.ts`）。

审计器用原生 `tree-sitter` 绑定解析 TSX/JSX、HTML、CSS：TSX/JSX 走 AST 视图（含 `cx|clsx|classnames|cn|classNames`、模板字符串、style 对象），HTML 配合最小 CSS 级联做计算样式规则，Vue/Svelte/SCSS/LESS 保持文本扫描。

**零告警覆盖摘要**：0 finding 时摘要会输出 `ZERO-FINDING COVERAGE`，列出规则表路径、规则数、扫描文件类型分布，并提示 CSS 属性路径与中文文案路径是否实际运行。`--json` 模式下这段走 stderr，不污染 JSON。

## 覆盖范围

| 输入来源 | 由谁检查 | 例子 |
| --- | --- | --- |
| Tailwind 类名 / JSX 文本 / `cn()` 调用 | oxlint 插件 + TypeScript 审计器 | `mt-[13px]`、`Welcome back!`、`bg-gradient-to-r` |
| 中文文案 | TypeScript 审计器 | 欢迎回来、赋能、AI 驱动、10 倍更快、示例数据 |
| 手写 CSS 属性 | TypeScript 审计器 | `margin: 13px`、`letter-spacing: .3em`、`radial-gradient` |
| HTML DOM 计算样式 / 语义类名 | TypeScript 审计器（tree-sitter + 级联） | `.badge { border-radius: 999px }`、`.query { letter-spacing: .3em }` |
| Vue / Svelte | TypeScript 审计器文本扫描 | 只做文本匹配，不做 AST |

## 宿主项目接入

不发布 npm，以 workspace 子目录方式接入。假设放到 `tools/slop-audit`：

1. 复制 `src/slop-audit` 到宿主项目的 `tools/slop-audit`。
2. 宿主 `pnpm-workspace.yaml` 加：
   ```yaml
   packages:
     - "tools/slop-audit"
   ```
3. 宿主 `package.json`：
   ```json
   {
     "devDependencies": {
       "oxlint": "^1.95.0",
       "@luminwolf/slop-audit": "workspace:*"
     },
     "scripts": {
       "prelint": "pnpm --filter @luminwolf/slop-audit build",
       "lint": "oxlint"
     }
   }
   ```
4. 宿主 `.oxlintrc.json`：
   ```json
   {
     "jsPlugins": ["@luminwolf/slop-audit"],
     "rules": {
       "slop-audit/arbitrary-spacing": "warn",
       "slop-audit/tw-purple-gradient": "error"
     }
   }
   ```
   规则名前缀 `slop-audit/` 来自插件的 `meta.name`，与包名 `@luminwolf/slop-audit` 无关。

**另一种接法**：不声明 workspace 依赖，改用相对路径 `"jsPlugins": ["./tools/slop-audit/dist/index.js"]`。此时宿主必须自己安装 `@oxlint/plugins`，否则 `import` 解析失败。

| 接法 | 优点 | 代价 |
| --- | --- | --- |
| workspace 包名 | 依赖由 pnpm 统一管理，插件升级即生效 | 宿主必须是 pnpm workspace |
| 相对路径 | 宿主不必是 workspace | 需手动安装 `@oxlint/plugins`，且路径随目录结构调整 |

oxlint 配置自动发现只认 `.oxlintrc.json` / `.oxlintrc.jsonc` / `oxlint.config.ts` / `oxlint.config.mts`。自定义文件名（如 `.oxlintrc.slop.json`）必须显式 `--config`，否则规则不会加载。
