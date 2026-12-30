// 规则依据 Damir Sokolovsky 的 unslop（CC BY 4.0），沿用 Python 扫描器的规则名和严重级别。
// https://heydamir.design/unslop
const token = pattern => tokens => tokens.some(value => pattern.test(value));
const property = (key, pattern) => (name, value) => key.test(name) && pattern.test(value);
const offGrid = n => Math.abs(n) !== 2 && n % 4 !== 0;

function pixels(value, test) {
  if (typeof value === "number") return test(value);
  return [...value.matchAll(/(-?\d+(?:\.\d+)?)px\b/gi)].some(m => test(Number(m[1])));
}

// 和 Python 的 has_neon 一样，描边和阴影只筛选高饱和的蓝紫、青色等。
function chromatic(value, neonOnly = false) {
  const body = String(value).replace(/\b(?:url|var)\([^)]*\)/gi, "");
  if (/\b(purple|violet|indigo|fuchsia|magenta|rebeccapurple|cyan|teal)\b|#ec4899\b/i.test(body)) return true;
  if (!neonOnly && /\b(aqua|blue|pink|orange|green|red|yellow|gold)\b/i.test(body)) return true;
  for (const match of body.matchAll(/#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})\b|rgba?\(([^)]*)\)|hsla?\([^, ]+[, ]+([\d.]+)%/gi)) {
    if (match[3] !== undefined) {
      if (!neonOnly && Number(match[3]) > 10) return true;
      continue;
    }
    const hex = match[1];
    const rgb = hex
      ? (hex.length < 5 ? hex.replace(/./g, "$&$&") : hex).slice(0, 6).match(/../g).map(c => parseInt(c, 16))
      : (match[2].match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    if (rgb.length === 3 && (neonOnly ? rgb[2] - rgb[0] > 40 : Math.max(...rgb) - Math.min(...rgb) > 24)) return true;
  }
  return false;
}

function gradient(tokens) {
  if (!tokens.some(t => /^(?:bg|text|border)-gradient(?:-|$)|^bg-linear-/.test(t))) return false;
  const stops = tokens.map(t => /^(?:from|via|to)-([a-z]+)-\d+/.exec(t)?.[1]).filter(Boolean);
  return stops.length < 2 || new Set(stops).size > 1;
}

function unqualified(text) {
  for (const change of text.matchAll(/[+-]\d+(?:\.\d+)?%/g)) {
    const before = text.slice(Math.max(0, change.index - 60), change.index).split(/[%|;；。，\n]/).at(-1);
    const end = change.index + change[0].length;
    const after = text.slice(end, end + 60).split(/[%|;；。，\n]/, 1)[0];
    if (!/同比|环比/.test(before) && !/同比|环比|\bvs\b|compared|last\s+\w+|previous/i.test(after)) return true;
  }
  return false;
}

const emoji = /[\p{Emoji_Presentation}\u2600-\u27BF\u2B00-\u2BFF]/u;
const check = (level, message, tests) => ({ level, message, ...tests });

export const checks = {
  // 间距
  "arbitrary-spacing": check("medium", "自定义间距偏离 4px 网格，请检查间距刻度。", {
    classes: tokens => tokens.some(t => {
      const match = /^-?[mp][trblxy]?-\[(\d+(?:\.\d+)?)px\]$/.exec(t);
      return match && offGrid(Number(match[1]));
    }),
  }),
  "css-spacing-off-grid": check("medium", "请将内外边距对齐到 4px 网格，2px 微调可保留。", {
    style: (name, value) => /^(margin|padding)(?:-[a-z-]+)?$/.test(name) && pixels(value, offGrid),
  }),
  "css-gap-off-grid": check("low", "请检查行列间距是否对齐 4px 网格。", {
    style: (name, value) => /^(?:row-|column-)?gap$/.test(name) && pixels(value, offGrid),
  }),
  "fixed-height-off-grid": check("low", "请检查固定高度是否对齐 4px 网格。", {
    style: (name, value) => /^(?:max-|min-)?height$/.test(name) && pixels(value, offGrid),
  }),
  "translate-tweak": check("medium", "请优先通过容器间距对齐元素，避免小幅位移补偿。", {
    style: property(/^transform$/, /translate[XY]\(\s*-?[1-9]px\s*\)/i),
  }),

  // 颜色
  "tw-purple-gradient": check("critical", "请检查紫色或靛蓝渐变是否必要。", {
    classes: token(/^(?:from|to|via)-(?:purple|violet|fuchsia|indigo)-\d+(?:\/|$)/),
  }),
  "css-purple-gradient": check("critical", "请用中性色的明度变化替代彩色线性渐变。", {
    style: (name, value) => /^background(?:-image)?$/.test(name) && /linear-gradient\(/i.test(value) && chromatic(value),
  }),
  "colored-shadow": check("high", "请将彩色阴影改为低透明度中性阴影。", {
    style: (name, value) => /^(?:box|text)-shadow$/.test(name) && chromatic(value, true),
  }),
  "glass-blur": check("medium", "请检查毛玻璃效果能否用实色表面代替。", {
    classes: token(/^backdrop-blur-(?:\[\d+px\]|\d+px)$/),
    style: property(/^(?:-webkit-)?backdrop-filter$/, /\bblur\(\s*\d+px\s*\)/i),
  }),
  "rainbow-gradient": check("critical", "请检查青蓝到紫色的跨色相渐变。", {
    classes: tokens => tokens.some(t => /^(from|via|to)-(cyan|teal|sky|blue)-\d+(?:\/|$)/.test(t)) &&
      tokens.some(t => /^(from|via|to)-(purple|violet|fuchsia)-\d+(?:\/|$)/.test(t)),
  }),
  "neon-border": check("high", "请检查高饱和描边，优先使用低对比度中性边框。", {
    style: (name, value) => /^(?:border(?:-(?:top|right|bottom|left))?|outline)(?:-color)?$/.test(name) && chromatic(value, true),
  }),
  "tw-gradient-class": check("high", "请确认渐变只用于同一中性色的明度变化。", {
    classes: gradient,
  }),
  "radial-or-fixed-bg": check("medium", "请检查径向渐变或固定背景是否干扰内容。", {
    style: (name, value) => (/^background(?:-image)?$/.test(name) && /radial-gradient\(/i.test(value)) ||
      (name === "background-attachment" && value === "fixed"),
  }),

  // 图标与文案
  "label-emoji": check("critical", "请移除标签中的装饰性表情符号。", {
    text: text => /\b(?:New|Beta|Pro|Hot)\b\s*(?:✨|🚀|🔥|⭐|💡|👋)/i.test(text),
  }),
  "emoji-as-icon": check("high", "请检查表情符号，装饰图标应使用统一图标库。", {
    text: text => emoji.test(text),
  }),
  greeting: check("high", "请用页面名或时间段替代问候式标题。", {
    text: text => /\b(?:Welcome\s+back|Hello|Hi|Hey)\b,?\s+[A-Za-z]+\s*(?:!|👋)/i.test(text),
  }),
  "marketing-words": check("high", "请用具体功能替代营销用语。", {
    text: text => /\b(?:supercharge|seamless|unlock(?:ing|s)?|magic(?:al|ally)?|cutting-edge|next-gen(?:eration)?|effortless|game-chang(?:er|ing|ers)|revolutioni[sz]\w*)\b/i.test(text),
  }),
  "ai-powered": check("high", "请具体说明 AI 在此处完成的任务。", {
    text: text => /\bAI[\s-]*powered\b/i.test(text),
  }),
  "social-proof": check("medium", "请核实所引用的客户数或使用人数。", {
    text: text => /\b(?:Loved|Trusted|Used)\s+by\s+\d[\d,]*\+?\s+(?:teams|users|companies|customers|people)\b/i.test(text),
  }),
  "hype-number": check("medium", "请为倍数宣称补充可验证的比较依据。", {
    text: text => /\b(?:10x|100x|1000x)\s+(?:faster|better|easier|more)\b/i.test(text),
  }),
  "multi-bang": check("medium", "请移除界面文案中的感叹号。", {
    text: text => /[!！]/.test(text),
  }),
  "placeholder-data": check("medium", "请替换占位姓名、公司名或数据。", {
    text: text => /\b(?:lorem ipsum|John Doe|Jane Doe|Acme(?: Corp)?|123,456|mockData|placeholderData)\b|\[X\]/i.test(text),
  }),
  "trailing-period": check("low", "短标签、按钮和标题末尾可省略句号。", {
    text: (text, tag) => /^(?:button|label|h[1-6]|span|a|li)$/.test(tag) && /^[^.!?。！？]{1,40}[.。]$/.test(text),
  }),
  "long-label": check("low", "请将带省略号的标签简化为简短名称。", {
    text: (text, tag) => tag === "label" && /(?:\.{3}|…)$/.test(text),
  }),
  "unqualified-change": check("medium", "请为变化幅度补充比较对象，例如“同比 +12%”。", {
    text: unqualified,
  }),

  // 字体
  "heavy-weight": check("medium", "请检查过重字重，优先用字号和色阶表达层级。", {
    classes: token(/^font-(?:bold|extrabold|black)$/),
    style: property(/^font-weight$/, /^(?:[789]00|bold|extrabold|black)$/i),
  }),
  "negative-tracking": check("medium", "请检查负字距对小字号可读性的影响。", {
    classes: token(/^tracking-\[-[\d.]+[a-z]*\]$/),
    style: property(/^letter-spacing$/, /^-[\d.]+/),
  }),
  "wide-tracking": check("medium", "请检查标签的字间距是否过宽。", {
    classes: token(/^tracking-(?:wide|wider|widest|\[wide(?:r|st)?\])$/),
    style: property(/^letter-spacing$/, /^0?\.[2-9]/),
  }),
  "uppercase-label": check("medium", "请检查全大写标签是否需要改为句首大写。", {
    classes: token(/^uppercase$/),
    style: property(/^text-transform$/, /^uppercase$/i),
  }),
  "gradient-text": check("critical", "检测到透明文字色，请检查是否使用了渐变文字。", {
    style: property(/^(?:-?webkit-text-fill-color|color)$/, /^transparent$/i),
  }),
  "tw-gradient-text": check("critical", "请检查背景裁剪到文字的效果，优先使用实色文字。", {
    classes: token(/^bg-clip-text$/),
  }),
  "italic-emphasis": check("low", "请检查斜体强调能否改用字号或颜色。", {
    classes: token(/^(?:text-|font-)?italic$/),
    style: property(/^font-style$/, /^italic$/i),
  }),

  // 布局与细节
  "centered-stack": check("medium", "请检查全部居中的竖排布局是否适合当前内容。", {
    classes: tokens => (tokens.includes("flex") || tokens.includes("grid")) &&
      ["items-center", "justify-center", "flex-col", "text-center"].every(t => tokens.includes(t)),
  }),
  "narrow-column": check("medium", "请检查居中的窄列是否限制了应用的可用宽度。", {
    classes: tokens => tokens.includes("mx-auto") && tokens.some(t => /^max-w-(?:\[[2-6]\d{2}px\]|sm|md|lg|xl)$/.test(t)),
  }),
  "big-radius": check("medium", "请检查过大的圆角是否符合控件层级。", {
    classes: token(/^rounded-(?:full|3xl)$/),
    style: (name, value) => name === "border-radius" && pixels(value, n => n >= 20),
  }),
  "badge-pill": check("low", "请检查徽标的胶囊圆角是否必要。", {
    classes: tokens => tokens.includes("rounded-full") && tokens.some(t => /^(?:badge|pill|tag)$/.test(t)),
  }),
  "stat-decoration": check("medium", "请检查指标卡中的迷你图表是否传达了额外信息。", {
    classes: token(/^(?:sparkline|mini-bar|miniBar|tally)$/),
  }),

  // 视觉与动效
  "decorative-nouns": check("high", "请检查装饰造型是否与产品内容相关。", {
    classes: token(/^(?:blob|orb|bubble|sphere|nebula|holo|crystal|glow)$/),
  }),
  "purple-bg": check("medium", "请检查高饱和背景是否压过了内容。", {
    classes: token(/^bg-(?:purple|violet|fuchsia|indigo)-\d+(?:\/|$)/),
    style: (name, value) => /^background(?:-color)?$/.test(name) && !/gradient\(/i.test(value) && chromatic(value),
  }),
  "heavy-blur-filter": check("medium", "请检查大范围模糊滤镜是否必要。", {
    style: (name, value) => name === "filter" && Number(/blur\(\s*(\d+)px/i.exec(value)?.[1]) >= 20,
  }),
  "looping-animation": check("high", "请移除没有功能意义的循环动画。", {
    classes: token(/^animate-(?:pulse|ping|spin|bounce|float|wiggle|\[.*(?:float|pulse|shimmer|infinite).*\])$/),
    style: property(/^animation(?:-iteration-count)?$/, /\binfinite\b/i),
  }),
  "transition-all": check("medium", "请明确列出需要过渡的属性。", {
    classes: token(/^transition-all$/),
    style: property(/^transition(?:-property)?$/, /(?:^|,)\s*all\b/i),
  }),
  "transition-layout": check("high", "请避免过渡宽高、位置或外边距。", {
    style: property(/^transition(?:-property)?$/, /(?:^|,)\s*(?:width|height|top|left|right|bottom|margin[\w-]*)\b/i),
  }),
  "hover-scale": check("medium", "请检查悬停缩放能否改为色彩变化。", {
    classes: (_, raw) => raw.some(t => /(?:^|:)hover:!?scale-(?:\d+|\[[^\]]+\])!?$/.test(t)),
  }),
  "long-animation": check("low", "请检查超过 3 秒或无限循环的动画。", {
    style: (name, value) => {
      if (!/^animation(?:-duration)?$/.test(name)) return false;
      const duration = /(?:^|\s)([\d.]+)(ms|s)\b/.exec(value);
      return /\binfinite\b/i.test(value) || (duration && Number(duration[1]) > (duration[2] === "ms" ? 3000 : 3));
    },
  }),
};
