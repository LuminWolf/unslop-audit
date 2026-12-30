# unslop 的 Oxlint 插件

插件使用 [Oxlint 的 JavaScript 插件接口](https://oxc.rs/docs/guide/usage/linter/js-plugins)，
直接读取 JSX / TSX 语法树。无需构建、启动 Python 或安装其他解析器。测试环境为 Node.js 24 和 Oxlint 1.100.0。

## 接入项目

以下示例假设 `oxlint/` 目录和项目的 Oxlint 配置文件位于同一层。也可以把插件放在其他位置，
相应调整 `jsPlugins` 中相对于配置文件的路径。运行时只需要该目录顶层的 `.mjs` 文件。

**只做 UI 审计**时，在项目根目录运行以下命令，将 `src` 换成要检查的目录。

```sh
npx --yes oxlint@1.100.0 -c oxlint/recommended.mjs src
```

**保留现有检查**时，将插件路径和选用的规则合并到 `.oxlintrc.json` 对应字段中。
例如把渐变文字设为错误，把间距偏差设为警告。

```json
{
  "jsPlugins": ["./oxlint/index.mjs"],
  "rules": {
    "unslop/tw-gradient-text": "error",
    "unslop/css-spacing-off-grid": "warn"
  }
}
```

使用 JavaScript 配置时，可以导入整套规则，再覆盖个别级别。

```js
import { recommended } from "./oxlint/index.mjs";

export default {
  jsPlugins: ["./oxlint/index.mjs"],
  rules: {
    ...recommended,
    "unslop/greeting": "off",
    "unslop/transition-all": "error",
  },
};
```

[独立配置](recommended.mjs)只启用本插件的 49 条规则。
Python 的 `critical` 和 `high` 对应 `error`，`medium` 和 `low` 对应 `warn`。
Oxlint 遇到错误会返回非零退出码，CI 可加 `--deny-warnings` 将警告也视作失败。
需要机器可读的诊断时加 `--format json`。

## 检查范围

- `className` 和 `class` 支持字符串、模板、局部 `const`、条件表达式以及 `cn`、`cx`、`clsx`、`classnames` 和 `classNames` 的常见写法。三元表达式的两个分支分开检查。
- `style` 支持对象字面量、常量对象及其展开。按声明顺序处理覆盖关系，间距等长度属性的数值按像素计算。
- 文案取自 JSX 文本和可静态求值的子表达式。注释、未渲染的字符串和普通业务对象不会作为界面文案检查。
- 金额格式和 SVG 图标只在同一棵 JSX 树中比较，按钮数量按直接同级元素计算。报告定位到 JSX 使用处或内联样式属性。

插件不执行应用代码，无法推断的动态值可能漏检。复杂表达式有展开上限。
检查结果是供人复核的提示，不会自动改写界面。独立 HTML、CSS、完整评分和原报告格式请继续使用 Python 入口。
两种入口共享规则名，语法树上下文和诊断条数可能不同。

## 开发与测试

在仓库根目录运行以下命令。Oxlint 仅作为插件子目录的开发依赖。

```sh
npm ci --prefix oxlint
npm test --prefix oxlint
```

[规则测试](test/rules.test.mjs)通过 Oxlint `RuleTester` 覆盖每条规则的正反例。
[命令行测试](test/cli.test.mjs)用真实的 Oxlint 执行仓库中的 TSX 样例，校验规则名、诊断位置、配置与退出码。

规则依据 Damir Sokolovsky 的 [unslop](https://heydamir.design/unslop)
（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)），由本项目的 Python 审计规则改编为 JSX 语法树检查。
