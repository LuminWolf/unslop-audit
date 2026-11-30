# fix(审计规则误报排除逻辑代码) · 更正计划

> 本文替代用户粘贴的初版规划。基于 2026-11-29 的只读核对，修正了初版中 5 处会导致实现走不通或正例回归的描述。
> 当前状态：**仅规划，未改任何代码、测试或业务文件**。

## 1. 目标与范围

对 `apps/luminism-webui` 跑新版 audit 得到 3 条 finding，其中 2 条误报：

| finding | 判定 | 处理 |
| --- | --- | --- |
| `src/styles.css:74` 非 4px 网格固定高度 | 真问题 | 已在 webui 单独改为 8px，不属本计划 |
| `src/api.ts:31` `if (!response.ok)` | 误报 | 让文案规则不再扫逻辑代码 |
| `src/styles.css:129` `button:hover { background: #9fc2ff }` | 误报 | 让 `purple-bg` 只看大面积紫/靛蓝表面 |

原则：用视图层和规则 guard 消除误报，不改业务代码迁就工具；不改规则 ID / 维度 / 严重级别 / 消息。

## 2. 已核对的事实（与初版描述一致）

- `scan.ts:76-88`：只有 `.tsx/.jsx` 走 `TsxBuilder`，`.ts/.js` 直接走 `makeTextView()`。
- `view.ts:24-32`：`makeTextView()` 只屏蔽注释，代码与字符串一视同仁。
- `context.ts:129-143`：`isTextNodeBang` 用 `rightAngle > leftAngle` 猜 JSX 文本节点。
- `context.ts:32-57`：`isChromatic` 只看最大/最小通道差，`hasChroma` 对所有有彩度颜色返回 true。
- `rules.ts:547-559`：`purple-bg` 的 CSS matcher 用 `hasChroma(match[1])`；`rules.ts:267-271` 的 `multi-bang` 用 `isTextNodeBang` 守卫 ASCII `!+`，全角 `！+` **没有** guard。
- `package.json:23` 已装 `tree-sitter-typescript@^0.23.2`；`grammar.ts:5-27` 缺依赖返回 `null`；`tsx-ast.ts:314-349` 解析失败返回 `null`；`scan.ts:59-65,83` 用 `warn()` 把 WARNING 写 stderr。
- `report.ts:133-154` 的 `ZERO-FINDING COVERAGE` 在 `--json` 时由 `cli.ts:83` 写 stderr，stdout 保持纯 JSON；`integration.test.ts:70-75` 已断言这一点。

## 3. 初版规划的问题与更正

1. **Guard 接口拿不到节点类型**：`types.ts:71` 是 `Guard = (text, match) => boolean`，`matching.ts:21-22` 只传视图文本和正则命中。初版 3.2「改用视图提供的节点类型」无法直接实现。
   - 更正：不改 Guard 接口；沿用 `tsx-ast.ts:329-345` 的「片段附加 + 结构化标记」做法，让脚本视图把字符串片段写成 `<text>…</text>`，guard 从视图文本判断结构。备选（需另行批准）才是扩展 Guard 接口。
2. **`.ts` 正例会被误杀**：`isTextNodeBang` 要求 `>` 在 `<` 之后。若脚本视图只暴露裸 `"完成!"`，两个 `lastIndexOf` 都是 -1，正例不再上报。
   - 更正：脚本视图必须输出 `<text>完成!</text>` 这类成对标记；guard 同时要求成对闭合标签，避免泛型 `Promise<GameResponse>` 继续误导。
3. **`isLargeSurface` 对 Tailwind 分支无效**：`ClassMatcher.find` 传给 guard 的 `text` 只是 class 属性值（`matching.ts:48`），看不到选择器。
   - 更正：`isLargeSurface` 只挂在 CSS `background:` 的 `text()` matcher 上；`cls(bg-purple-*)` 分支保持原样。
4. **P5 用例位置不对**：断言在 `src/slop-audit/tests/audit/*.test.ts`；`tsx.test.ts:14-16` 只发现 `case.tsx`，`cases.test.ts:9` 只读 `cases.json`。仅新增 `tests/unittests/**/case.ts` 不会被发现；且 `tsx.test.ts:43` 断言 fixture 恰好 17 个，不能新增 `case.tsx` fixture。
   - 更正：新增独立测试文件 + 向 `cases.json` 增加 CSS 用例；不动 shared fixtures，不动现有 17 个 fixture 目录。
5. **验收命令与环境**：`pnpm help audit` 确认 `pnpm audit` 是 pnpm 内置依赖审计命令，不会执行本仓库同名 script；当前工作区没有 `apps/` 目录，`dist/` 也未构建。
   - 更正：验收命令用 `pnpm run audit -- apps/luminism-webui`，且必须在含 webui 代码的工作区、先 build 后执行。
6. **细节修正**：`hasChroma` 还被 `rules.ts:113` 的渐变规则使用（霓虹走 `hasNeon`/`isChromatic`），不得改其语义；初版「命名色只认 5 个词」会丢掉 `rebeccapurple`，更正为保留它；HSL/HSLA 暂不判定并在已知限制中说明；`.tsx` 中的泛型已被 AST 视图屏蔽（`tsx-ast.ts:329`），泛型误导实际只发生在 `.ts` 文本视图回退路径。

## 4. 修正后的方案

### 4.1 P1 新增 `src/slop-audit/src/audit/script-view.ts`

导出 `buildScriptView(text: string): ScanView | null`：

- 复用 `grammar.ts` 的 `loadParserClass()` 与 `loadGrammar("tree-sitter-typescript", ["typescript", "ts"])`；缺依赖或 Query/Parser 不可用时返回 `null`，不写 stderr。
- `parser.parse(text)` 后若 `rootNode.hasError` 返回 `null`；整体 `try/catch` 返回 `null`。
- 递归收集 `string` / `template_string` 节点：只取 `string_fragment` 与 `escape_sequence` 的静态片段，`template_substitution` 整段跳过（不递归），每段作为独立 fragment，源偏移取该片段的 `startIndex`。对象属性里的字符串字面量本来就是 `string` 节点，无需另设「文案属性」分支。
- 每个 fragment 写成 `<text>${escapedSegment}</text>`，`<`/`>` 转义为 `&lt;`/`&gt;`，避免破坏结构化判断；与 `tsx-ast.ts:285` 的做法一致。
- 视图构造沿用 `tsx-ast.ts:329-345`：源区等长空格（保留 `\r\n`）、恒等 `offsets`；每个 fragment 前追加一个 `\n`，fragment 每个字符的 offset 都指向其源起始偏移；`lineStarts` 只用源文本的 `lineStarts(text)`。`sourceSpan()` 把命中映射回源偏移，行号仍正确。

### 4.2 P2 `scan.ts` 接入脚本视图

- 新增 `fromScript(text)`，内部调用 `buildScriptView()`，返回 `ScanView | null`。
- `scanFile` 中 `.ts/.js` 走该视图；返回 `null` 时 `warn(\`脚本 AST 视图不可用，回退到文本视图: ${filepath}\`)` 并回退 `fromSource(text)`。WARNING 只走 stderr，不污染 stdout。
- `.tsx/.jsx` 分支保持不变。

### 4.3 P3 `context.ts` 收紧 guard

- `isTextNodeBang`：保留 `previous === "<" / "="`、following 以 `=` 开头、`^important` 等排除；把 `rightAngle > leftAngle` 换成结构化判断——取 match 前最近的 `<` 与 `>`，从该 `>` 到 match 之后最近的 `<` 之间必须存在与开标签同名的 `</tag>`。`<text>完成!</text>` 与 `<button>Ship it!</button>` 命中，`if (!response.ok)` / `Promise<GameResponse>` 不命中。ASCII `!` 继续用此 guard；全角 `！` 规则（`rules.ts:270`）无 guard，靠脚本视图屏蔽代码，不改其形态。
- 新增 `isPurpleOrIndigo(token)`：命名色认 `purple|violet|fuchsia|indigo|magenta|rebeccapurple`（大小写不敏感、词边界）；hex/rgb(a) 解析出 r/g/b 后用 `b - g > 40 && r - g > 20`；HSL/HSLA 返回 `false`（已知限制，宁漏勿误报）。`#9fc2ff` 的 `r-g=-35` 被排除，`#4c1d95` 的 `r-g=47` 命中。
- 新增 `isLargeSurface(text, match)`：照 `inPseudoElement`（`context.ts:113-127`）取 match 前最近 `{` 之前的 selector；selector 含 `\b(?:button|a|input|select|textarea)\b` 或 `:hover/:focus/:active/:visited/:disabled/:checked` 时返回 `false`，否则 `true`。
- `hasChroma` / `hasNeon` / `isChromatic` 语义不变。

### 4.4 P4 `rules.ts` 换 guard

- `purple-bg` 的 `text()` matcher guard 改为 `(body, match) => isLargeSurface(body, match) && isPurpleOrIndigo(match[1])`；`cls(bg-purple-*)` 分支不动。
- 规则 ID、维度 `8-Visuals`、严重级别 `medium`、消息与建议全部保持兼容。

### 4.5 P5 测试（需单独批准）

- 新增 `src/slop-audit/tests/audit/script-view.test.ts`，用临时文件覆盖：
  - `.ts`：`if (!response.ok)`、`a !== b`、`color: red !important` 不报；`"完成!"`、`` `完成!` ``、`` `${name}完成!` `` 的静态片段各报一次 `multi-bang`。
  - `.tsx`：`Promise<GameResponse>` 之后的 `<div>完成!</div>` 仍报一次（防泛型回归）。
  - `.css`：`button:hover { background: #9fc2ff }` 不报；`body { background: #4c1d95 }` 报一次 `purple-bg`。
- 向 `src/slop-audit/tests/audit/cases.json` 增加上述 CSS 正反例；注意 `cases.test.ts:34-39` 的「无死规则」约束。
- 不新增 `tests/unittests/**/case.tsx`（`tsx.test.ts:43` 固定 17 个），不改 `tests/shared/cases/**`，不改 `integration.test.ts` 的 `ZERO-FINDING COVERAGE` 断言。

### 4.6 P6 由用户执行（助手不运行）

```bash
pnpm build
pnpm test
pnpm run audit -- apps/luminism-webui
```

第三条须在含 webui 代码的工作区执行；不要用 `pnpm audit`（pnpm 内置依赖审计命令）。

## 5. 分步点

| 步骤 | 文件 | 改动 | 前置 |
| --- | --- | --- | --- |
| P1 | `src/slop-audit/src/audit/script-view.ts`（新增） | 脚本文案视图、成对 `<text>` 标记、偏移映射、安静回退 | 批准新增文件 |
| P2 | `src/slop-audit/src/audit/scan.ts` | `.ts/.js` 接入脚本视图，WARNING 走 stderr 后回退 | P1 |
| P3 | `src/slop-audit/src/audit/context.ts` | 收紧 `isTextNodeBang`；新增 `isPurpleOrIndigo` / `isLargeSurface` | P1 |
| P4 | `src/slop-audit/src/audit/rules.ts` | `purple-bg` 换用新 guard，元数据不变 | P3 |
| P5 | `src/slop-audit/tests/audit/**` | 新增测试文件、补 `cases.json` 正反例 | 单独批准改测试 |
| P6 | 用户执行 | `pnpm build` / `pnpm test` / `pnpm run audit -- apps/luminism-webui` | P1–P5 |

## 6. 验收标准

1. 在含 webui 的工作区，`pnpm run audit -- apps/luminism-webui` 不再报 `api.ts` 感叹号与 `button:hover` 紫色块；6px 修复后总 finding 为 0。
2. `pnpm test` 全绿，含新增正反例与 `ZERO-FINDING COVERAGE` 摘要断言。
3. grammar 缺失 / 解析失败时安静回退：WARNING 只在 stderr，JSON 模式 stdout 仍是纯 JSON。
4. 规则 ID、维度、严重级别不变；CSS 规则不搬进 oxlint 插件；`hasChroma` 语义不变。

## 7. 不做

- 不改 `apps/luminism-webui` 业务代码或配色。
- 不安装依赖、不构建、不跑单测 / 审计；这些命令交用户执行。
- 不改测试代码，除非用户另行批准。
- 不改规则表 ID / 维度 / 严重级别 / 消息，不改 `hasChroma` 既有语义。
