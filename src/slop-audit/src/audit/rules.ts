import {
  hasChroma,
  hasClass,
  hasNeon,
  iconInconsistentGuard,
  inPseudoElement,
  isLargeSurface,
  isPurpleOrIndigo,
  isTextNodeBang,
  numberFormatGuard,
  offGridGuard,
  rtlGuard,
  sameHueClassGuard,
  tooManyActionsGuard,
  trailingPeriodGuard,
  unqualifiedChangeGuard,
} from "./context.js";
import { ClassMatcher, Matcher } from "./matching.js";
import type { Guard, Rule } from "./types.js";

const cls = (pattern: string, guard?: Guard) => new ClassMatcher(pattern, guard);
const text = (pattern: string, flags = "i", guard?: Guard) =>
  new Matcher(pattern, flags, guard);
const rule = (
  name: string,
  matchers: Array<ReturnType<typeof cls> | ReturnType<typeof text>>,
  dimension: string,
  severity: string,
  message: string,
  suggestion: string,
): Rule => ({ name, matchers, dimension, severity, message, suggestion });

export function buildRules(): Rule[] {
  return [
    // Spacing
    rule(
      "arbitrary-spacing",
      [
        cls(
          String.raw`\b[mp][trblxy]?-\[\s*(\d+)px\s*\]`,
          (_value, match) => {
            const value = Number(match[1]);
            return value % 4 !== 0 && value !== 2;
          },
        ),
      ],
      "1-Spacing",
      "medium",
      "非 4px 网格的自定义间距（如 mt-[13px]）",
      "替换为 4 的倍数: mt-3=12px, mt-4=16px, mt-5=20px",
    ),
    rule(
      "css-spacing-off-grid",
      [
        text(
          String.raw`\b(?:margin|padding)(?:-[a-z]+)?\s*:\s*([^;}]+)`,
          "i",
          offGridGuard,
        ),
      ],
      "1-Spacing",
      "medium",
      "非 4px 网格的 margin/padding（含多值、方向后缀）",
      "对齐到 4px 网格: 4/8/12/16/20/24/32；2px 微调可保留",
    ),
    rule(
      "css-gap-off-grid",
      [
        text(
          String.raw`\b(?:row-gap|column-gap|gap)\s*:\s*([^;}]+)`,
          "i",
          offGridGuard,
        ),
      ],
      "1-Spacing",
      "low",
      "非 4px 网格的 gap 值（含多值）",
      "使用 4 的倍数作为 gap",
    ),
    rule(
      "fixed-height-off-grid",
      [
        text(
          String.raw`\b(?:height|min-height|max-height)\s*:\s*([^;}]+)`,
          "i",
          offGridGuard,
        ),
      ],
      "1-Spacing",
      "low",
      "非 4px 网格的固定高度",
      "SKILL §1 要求 fixed heights 也在 4px 网格上",
    ),
    rule(
      "translate-tweak",
      [text(String.raw`\btranslate[XY]\(\s*[1-9]px\s*\)`)],
      "1-Spacing",
      "medium",
      "用 translate 微调对齐，间距本身没调好",
      "修正容器 padding / gap，而非 translate 补偿",
    ),
    // Color
    rule(
      "tw-purple-gradient",
      [cls(String.raw`\b(?:from|to|via)-(?:purple|violet|fuchsia|indigo)-\d+\b`)],
      "2-Color",
      "critical",
      "紫色/靛蓝渐变 — AI 生成 UI 最典型的标志",
      "删除渐变，用单色或从产品世界推导的中性色",
    ),
    rule(
      "css-purple-gradient",
      [
        text(String.raw`\blinear-gradient\s*\(([^)]*)\)`, "i", (_body, match) =>
          hasChroma(match[1]),
        ),
      ],
      "2-Color",
      "critical",
      "跨色相 linear-gradient（含 hex / rgba / 命名色）",
      "移除 hue 渐变；仅在同一个中性色内部做明度渐变",
    ),
    rule(
      "colored-shadow",
      [
        text(
          String.raw`\b(?:box-shadow|text-shadow)\s*:\s*([^;}]+)`,
          "i",
          (_body, match) => hasNeon(match[1]),
        ),
      ],
      "2-Color",
      "high",
      "彩色阴影/辉光 (glow)",
      "阴影只用中性色低透明度；暗色主题用 surface step",
    ),
    rule(
      "glass-blur",
      [
        cls(String.raw`\bbackdrop-blur-\[?\d+px\]?`),
        text(String.raw`\bbackdrop-filter\s*:\s*blur\(\s*\d+px\s*\)`),
        text(String.raw`(?<![\w-])blur\s*:\s*\d{2,}px`),
      ],
      "2-Color",
      "medium",
      "大面积毛玻璃效果 (glassmorphism)",
      "去掉毛玻璃，用实色 surface + hairline 边框",
    ),
    rule(
      "rainbow-gradient",
      [
        cls(
          String.raw`\b(?:from|to|via)-(?:cyan|teal|sky|blue)-\d+\b`,
          (value) =>
            /\b(?:to|from|via)-(?:purple|violet|fuchsia)-\d+\b/i.test(value),
        ),
      ],
      "2-Color",
      "critical",
      "青→紫 / 蓝→紫 彩虹渐变 — AI 经典配色",
      "选定一个来自产品世界的 accent，其余用中性色阶",
    ),
    rule(
      "neon-border",
      [
        text(
          String.raw`\b(?:border(?:-[a-z]+)?|outline)\s*:\s*([^;}]+)`,
          "i",
          (_body, match) => hasNeon(match[1]),
        ),
      ],
      "2-Color",
      "high",
      "霓虹色边框（含 rgba 写法）",
      "边框用文字色 6-10% 透明度做 hairline",
    ),
    rule(
      "tw-gradient-class",
      [
        cls(
          String.raw`\b(?:bg|text|border|from|via|to)-gradient\b|\bbg-gradient-to-\w+`,
          sameHueClassGuard,
        ),
      ],
      "2-Color",
      "high",
      "Tailwind *-gradient 类，常伴随渐变滥用",
      "确认渐变仅限同色明度微差；删除跨 hue 渐变",
    ),
    rule(
      "radial-or-fixed-bg",
      [
        text(
          String.raw`\bradial-gradient\s*\(|\bbackground-attachment\s*:\s*fixed\b`,
        ),
      ],
      "2-Color",
      "medium",
      "radial-gradient 背景装饰 / 视差固定背景",
      "用纯色或极简图案代替",
    ),
    // Icons
    rule(
      "label-emoji",
      [text(String.raw`\b(?:New|Beta|Pro|Hot)\b\s*(?:✨|🚀|🔥|⭐|💡|👋)`)],
      "3-Icons",
      "critical",
      '"New ✨ / Beta 🚀 / Pro 🔥" 标签 — AI 最爱',
      "移除 emoji；确有标签需要时用安静的纯文字",
    ),
    rule(
      "icon-inconsistent",
      [text(String.raw`<svg\b[^>]*>`, "i", iconInconsistentGuard)],
      "3-Icons",
      "medium",
      "图标尺寸或描边不统一",
      "SKILL §3: one size and one stroke everywhere（16/18px, 1.5 stroke）",
    ),
    // Copy
    rule(
      "greeting",
      [text(String.raw`(?:Welcome\s+back|Hello|Hi|Hey)\s*,?\s*[A-Za-z]+\s*(?:!|👋)`)],
      "4-Copy",
      "high",
      "问候式标题（Welcome back, Name! 👋）",
      "用页面名或时间段做标题，如 'October 2026'",
    ),
    rule(
      "marketing-words",
      [
        text(
          String.raw`\b(?:supercharge|seamless|unlock(?:ing|s)?|magic(?:al|ally)?|cutting-edge|next-gen(?:eration)?|effortless|game-chang(?:er|ing|ers)|revolutioni[sz]\w*)\b`,
        ),
      ],
      "4-Copy",
      "high",
      "营销夸张词（supercharge / seamless / unlock / magic ...）",
      "用平实具体的语言描述产品做什么",
    ),
    rule(
      "ai-powered",
      [text(String.raw`\bAI[\s-]*powered\b`)],
      "4-Copy",
      "high",
      '"AI-powered" 滥用',
      "只在确实使用了 AI 的地方说明它做了什么",
    ),
    rule(
      "social-proof",
      [
        text(
          String.raw`\b(?:Loved|Trusted|Used)\s+by\s+\d[\d,]*\+?\s+(?:teams|users|companies|customers|people)\b`,
        ),
      ],
      "4-Copy",
      "medium",
      "无法核实的社交证明（Loved by 10,000+ teams）",
      "无法证实则删除；有真实数据才保留，并在报告里问用户确认",
    ),
    rule(
      "hype-number",
      [text(String.raw`\b(?:10x|100x|1000x)\s+(?:faster|better|easier|more)\b`)],
      "4-Copy",
      "medium",
      "夸张数字宣称（10x faster）",
      "换成可验证的具体对比",
    ),
    rule(
      "multi-bang",
      [
        text(String.raw`!+`, "i", isTextNodeBang),
        text(String.raw`！+`),
      ],
      "4-Copy",
      "medium",
      "界面文案里的感叹号（中英文单个 ! 也算）",
      "SKILL §4: No exclamation marks in interface text, and never !!",
    ),
    rule(
      "placeholder-data",
      [
        text(
          String.raw`\b(?:lorem ipsum|John Doe|Jane Doe|Acme(?:\s+Corp)?|\[X\]|123,456)\b|\bmockData\b|\bplaceholderData\b`,
        ),
      ],
      "4-Copy",
      "medium",
      "明显的占位/假数据（lorem / John Doe / Acme）",
      "用合理可信的数据替换；不要误伤普通英文单词与 CSS 伪类",
    ),
    rule(
      "trailing-period",
      [
        text(
          String.raw`<(?:button|label|h[1-6]|span|a|li)\b[^>]*>\s*([^<>.!?]{1,40}\.)\s*<`,
          "i",
          trailingPeriodGuard,
        ),
      ],
      "4-Copy",
      "low",
      "短字符串尾随句号",
      "SKILL §4: 标题/标签/按钮/说明结尾不加句号",
    ),
    rule(
      "long-label",
      [text(String.raw`<label\b[^>]*>\s*([^<]*\.{3})\s*</label>`)],
      "4-Copy",
      "low",
      "冗长占位式标签（Search anything...）",
      "短标签：Search，不是 Search anything...",
    ),
    rule(
      "unqualified-change",
      [
        text(String.raw`[+-]\d+(?:\.\d+)?%`, "i", unqualifiedChangeGuard),
      ],
      "4-Copy",
      "medium",
      "变化幅度缺少对比对象（+12%）",
      "写成 +12% vs last month / 3 fewer vs last month",
    ),
    // Chinese copy
    rule(
      "cn-greeting",
      [text(String.raw`(?:欢迎回来|欢迎使用|你好)[，,]?\s*[\u4e00-\u9fa5]{1,6}\s*[！!👋]`)],
      "4-Copy",
      "high",
      "中文问候式标题（欢迎回来，小明！）",
      "用页面名或时间段做标题，如「2026 年 11 月」",
    ),
    rule(
      "cn-marketing-words",
      [
        text(
          String.raw`(?:赋能|颠覆|革命性|划时代|史无前例|极致体验|行业领先|一站式|全方位|沉浸式|重磅|震撼|惊艳|全面提升|大幅优化|无缝体验|智能赋能|完美体验)`,
        ),
      ],
      "4-Copy",
      "high",
      "中文营销夸张词（赋能 / 颠覆 / 一站式 / 重磅 ...）",
      "用平实具体的语言描述产品做什么",
    ),
    rule(
      "cn-ai-powered",
      [text(String.raw`(?:AI|人工智能)[\s-]*(?:驱动|赋能|加持)`)],
      "4-Copy",
      "high",
      '"AI 驱动 / AI 赋能" 滥用',
      "只在确实使用了 AI 的地方说明它做了什么",
    ),
    rule(
      "cn-hype-number",
      [text(String.raw`(?:10|百|千|万)\s*倍\s*(?:更快|更好|更高效|提升|优化)`)],
      "4-Copy",
      "medium",
      "中文夸张数字宣称（10 倍更快）",
      "换成可验证的具体对比",
    ),
    rule(
      "cn-placeholder-data",
      [
        text(
          String.raw`(?:张三|李四|王五|某某(?:公司|科技|集团)|示例(?:数据|用户|公司)|测试(?:数据|用户|账号)|样例数据|12345678)`,
        ),
      ],
      "4-Copy",
      "medium",
      "明显的中文占位/假数据（张三 / 示例数据 / 某某公司）",
      "用合理可信的数据替换",
    ),
    // Type
    rule(
      "heavy-weight",
      [
        cls(String.raw`\bfont-(?:bold|extrabold|black)\b`),
        text(String.raw`\bfont-weight\s*:\s*(?:[789]00|bold|extrabold|black)\b`),
      ],
      "5-Type",
      "medium",
      "过重的字重（700-900），层级应靠字号和颜色",
      "层级用字号 + 色阶表达，字重控制在 400-600",
    ),
    rule(
      "negative-tracking",
      [
        text(String.raw`\bletter-spacing\s*:\s*-\s*[\d.]+`),
        text(String.raw`\btracking\s*:\s*-\s*[\d.]+`),
        cls(String.raw`\btracking-\[-[\d.]+\]`),
      ],
      "5-Type",
      "medium",
      "负 letter-spacing（收紧字间距），小字上尤其有害",
      "小字需要更大字号或稍宽间距来提升可读性",
    ),
    rule(
      "wide-tracking",
      [
        cls(String.raw`\btracking-(?:\[?(?:wide|wider|widest)\]?)\b`),
        text(String.raw`\bletter-spacing\s*:\s*0\.[2-9]`),
      ],
      "5-Type",
      "medium",
      "过宽字间距用于小字/标签（含 Tailwind 具名类）",
      "改用 Sentence case，去掉宽间距",
    ),
    rule(
      "uppercase-label",
      [
        text(String.raw`\btext-transform\s*:\s*uppercase\b`),
        cls(String.raw`\buppercase\b`),
      ],
      "5-Type",
      "medium",
      "全大写标签（NAVIGATION / PAID THIS MONTH）",
      "改为 Sentence case（Navigation / Paid this month）",
    ),
    rule(
      "gradient-text",
      [
        text(
          String.raw`\b(?:-webkit-text-fill-color|color)\s*:\s*transparent\b`,
          "i",
          inPseudoElementGuard,
        ),
      ],
      "5-Type",
      "critical",
      "渐变文字 (gradient text) — color:transparent",
      "删除，用实色文字表达层级",
    ),
    rule(
      "tw-gradient-text",
      [cls(String.raw`\bbg-clip-text\b|\btext-clip\b`)],
      "5-Type",
      "critical",
      "Tailwind gradient text（bg-clip-text）",
      "删除，用实色",
    ),
    rule(
      "italic-emphasis",
      [
        text(String.raw`\bfont-style\s*:\s*italic\b`),
        cls(String.raw`\b(?:text-italic|font-italic|italic)\b`),
      ],
      "5-Type",
      "low",
      "用 italic 做强调",
      "用字号或颜色表达层级，不用斜体强调",
    ),
    rule(
      "number-format",
      [text(String.raw`\$\s*\d[\d,]*(?:\.\d+)?`, "i", numberFormatGuard)],
      "5-Type",
      "medium",
      "数字格式不统一或未启用 tabular-nums",
      "SKILL §5: Numbers use tabular-nums and one format across the screen",
    ),
    // Layout
    rule(
      "centered-stack",
      [
        cls(
          String.raw`^(?=.*\b(?:flex|grid)\b)(?=.*\bitems-center\b)(?=.*\bjustify-center\b)(?=.*\bflex-col\b)(?=.*\btext-center\b).*$`,
        ),
      ],
      "6-Layout",
      "medium",
      "全居中 + 竖排堆叠布局 — 模板默认样式（顺序无关）",
      "考虑不对称分栏: 文字一侧 + 视觉另一侧",
    ),
    rule(
      "narrow-column",
      [
        cls(
          String.raw`\bmax-w-(?:\[?[2-6]\d{2}px\]?|sm|md|lg|xl)\b`,
          (value) => hasClass(value, "mx-auto"),
        ),
      ],
      "6-Layout",
      "medium",
      "App/Dashboard 被收窄成居中窄列（含具名尺度）",
      "App 应填满视口，sidebar 240-280px，内容区 fluid",
    ),
    rule(
      "too-many-actions",
      [text(String.raw`<button\b`, "i", tooManyActionsGuard)],
      "6-Layout",
      "medium",
      "首屏并排多个主按钮",
      "SKILL §6: one primary action and at most one secondary action",
    ),
    rule(
      "rtl-missing",
      [text(String.raw`<html\b[^>]*\blang="(?:ar|fa|ur|he)"`, "i", rtlGuard)],
      "6-Layout",
      "high",
      'RTL 语言缺少 dir="rtl"',
      "SKILL Checklist: dir 与 lang 都要设置，布局镜像、方向图标翻转",
    ),
    // Details
    rule(
      "big-radius",
      [
        cls(String.raw`\brounded-(?:full|3xl)\b`),
        text(String.raw`\bborder-radius\s*:\s*(?:9999px?|[2-9]\dpx)\b`),
      ],
      "7-Details",
      "medium",
      "全部元素都是大圆角/胶囊形",
      "嵌套圆角递减: 按钮 8-10, 卡片 12-16, 面板 14-20",
    ),
    rule(
      "badge-pill",
      [
        cls(
          String.raw`\b(?:badge|pill|tag)\b`,
          (value) => hasClass(value, "rounded-full"),
        ),
      ],
      "7-Details",
      "low",
      "Badge 全用 rounded-full 胶囊",
      "改用与控件一致的圆角，或直接用安静文字",
    ),
    rule(
      "stat-decoration",
      [cls(String.raw`\b(?:sparkline|mini-bar|miniBar|tally)\b`)],
      "7-Details",
      "medium",
      "Stat card 里塞 sparkline / mini bars 等装饰",
      "SKILL §7: Stat cards are numbers — 不放迷你图表去凑装饰",
    ),
    // Visuals
    rule(
      "decorative-nouns",
      [
        cls(String.raw`\b(?:blob|orb|bubble|sphere|nebula|holo|crystal|glow)\b`),
        text(
          String.raw`^\s*[.#](?:blob|orb|bubble|sphere|nebula|holo|crystal|glow)\b`,
          "im",
        ),
      ],
      "8-Visuals",
      "high",
      "AI 典型装饰词（blob / orb / nebula / holo ...）",
      "删除装饰性填充物，用产品自身内容承载视觉",
    ),
    rule(
      "purple-bg",
      [
        cls(String.raw`\bbg-(?:purple|violet|fuchsia|indigo)-\d+\b`),
        text(String.raw`\bbackground(?:-color)?\s*:\s*([^;}]+)`, "i", (body, match) =>
          isLargeSurface(body, match) && isPurpleOrIndigo(match[1]),
        ),
      ],
      "8-Visuals",
      "medium",
      "大面积紫色/靛蓝背景色块（含纯 CSS 与浅色档）",
      "背景用中性色阶；色彩只出现在 accent 和 moments 中",
    ),
    rule(
      "heavy-blur-filter",
      [
        text(
          String.raw`(?<![-\w])filter\s*:\s*blur\(\s*(\d+)px\s*\)`,
          "i",
          (_body, match) => Number(match[1]) >= 20,
        ),
      ],
      "8-Visuals",
      "medium",
      "大面积 blur 装饰滤镜",
      "移除模糊装饰层",
    ),
    // Motion
    rule(
      "looping-animation",
      [
        cls(
          String.raw`\banimate-(?:pulse|ping|spin|bounce|float|wiggle)\b|\banimate-\[[^\]]*(?:float|pulse|shimmer|infinite)[^\]]*\]`,
        ),
        text(String.raw`\banimation\s*:\s*[^;}]*\binfinite\b`),
      ],
      "9-Motion",
      "high",
      "循环动画（animate-pulse / ping / shimmer / float，不限时长）",
      "移除无功能意义的循环动画",
    ),
    rule(
      "transition-all",
      [
        cls(String.raw`\btransition-all\b`),
        text(String.raw`\btransition\s*:\s*all\b`),
      ],
      "9-Motion",
      "medium",
      "transition-all 全量过渡，性能差且意图不明",
      "明确列出属性: transition-colors / transition-[transform,opacity]",
    ),
    rule(
      "transition-layout",
      [
        text(
          String.raw`\btransition\s*:\s*(?:width|height|top|left|right|bottom|margin[\w-]*)\b`,
        ),
      ],
      "9-Motion",
      "high",
      "过渡了布局属性（width/height/top/left/margin）",
      "SKILL §9: Never animate width, height, top, left, margins or large blurs",
    ),
    rule(
      "hover-scale",
      [
        cls(String.raw`\bhover:scale-(?:\d+|\[[^\]]+\])`),
        text(String.raw`:hover\s*\{[^}]*transform[^}]*scale`),
      ],
      "9-Motion",
      "medium",
      "hover 时 scale 缩放 — AI 常见的过度交互",
      "hover 只做颜色/表面微变，不缩放",
    ),
    rule(
      "long-animation",
      [
        text(
          String.raw`\banimation\s*:\s*\w+\s+(\d+(?:\.\d+)?)s\b|\banimation\s*:\s*[^;}]*\binfinite\b`,
          "i",
          (_body, match) =>
            Boolean(
              (match[1] && Number(match[1]) > 3) ||
                match[0].toLowerCase().includes("infinite"),
            ),
        ),
      ],
      "9-Motion",
      "low",
      "过长的动画时长（>3s）或无限循环呼吸/浮动",
      "反馈动画 ≤150ms，进入动画 ≤300ms",
    ),
  ];
}

const inPseudoElementGuard: Guard = (text, match) => !inPseudoElement(text, match);

export const RULES = buildRules();
