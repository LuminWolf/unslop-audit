import assert from "node:assert/strict";
import { describe, it, test } from "node:test";
import { RuleTester } from "oxlint/plugins-dev";
import plugin, { recommended } from "../index.mjs";

RuleTester.describe = describe;
RuleTester.it = it;
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });
const covered = new Set();

function check(id, valid, invalid) {
  covered.add(id);
  tester.run(id, plugin.rules[id], {
    valid,
    invalid: invalid.map(code => typeof code === "string"
      ? { code, errors: [{ messageId: "detected" }] }
      : code),
  });
}

const tw = classes => `<div className="${classes}" />`;
const css = properties => `<div style={{ ${properties} }} />`;
const p = text => `<p>${text}</p>`;

check("arbitrary-spacing", [
  tw("mt-[2px] p-[12px] unrelated-mt-[13px]"),
  'const x = "mt-[13px]"; function A(x) { return <div className={x} /> }',
  'let x = "mt-[13px]"; x = ""; <div className={x} />',
  '<div className={clsx({ "p-[7px]": false })} />',
  '<div className={`${prefix}mt-[13px]`} />',
  '<div className={"mt-[13px]" + suffix} />',
  'const a = cx(a, a, a, a, a); <div className={a} />',
  '// <div className="mt-[13px]" />\nconst text = "mt-[13px]"; <div title={text} />',
], [
  tw("sm:hover:!mt-[13px]"),
  'const n = 13 as const; <div className={`card mt-[${n}px]`} />',
  '<div className={cn(["box", on && "mt-[13px]"], extra)} />',
  '<div className={"mt-[13px] " + extra} />',
  '<div class={classNames({ "p-[7px]": active })} />',
  'const x = "p-[12px]"; function A() { const x = "p-[13px]"; return <div className={x} /> }',
]);
check("css-spacing-off-grid", [
  css('padding: "2px 12px", marginLeft: -8, gap: 13'),
  css("padding: 13, padding: variable"),
  css("padding: 13, ...overrides"),
  'const base = { padding: 13 }; <div style={{ ...base, padding: 12 }} />',
  'const x = { padding: 13 }; <div data-info={x} />',
], [
  css('margin: "12px 5px"'),
  'const x = { paddingTop: 13 } satisfies Style; <div style={x} />',
  'const base = { padding: 13 }; <div style={{ ...base, gap: 12 }} />',
  css("...defaults, marginBottom: 11"),
  { code: '// padding: 13px\n<div style={{ padding: 13, margin: 7 }} />',
    errors: [{ messageId: "detected", line: 2, column: 14 }, { messageId: "detected", line: 2, column: 27 }] },
]);
check("css-gap-off-grid", [css('gap: "12px 2px", padding: 13')], [css("columnGap: 13")]);
check("fixed-height-off-grid", [css("lineHeight: 17, height: 40")], [css("minHeight: 37")]);
check("translate-tweak", [css('transform: "translateX(32px)"')], [css('transform: "translateY(-3px)"')]);

check("tw-purple-gradient", [tw("from-stone-800"), tw("from-indigo-500-custom")], [
  tw("via-indigo-400"), tw("from-purple-500/50"),
]);
check("css-purple-gradient", [
  css('background: "linear-gradient(#eee, rgb(30, 30, 30))"'),
], [
  css('backgroundImage: "linear-gradient(to right, #333, #a855f7)"'),
  css('background: "linear-gradient(red, blue)"'),
]);
check("colored-shadow", [
  css('boxShadow: "0 1px 3px rgba(0,0,0,.1)"'),
], [css('textShadow: "0 0 12px rgba(168,85,247,.7)"')]);
check("glass-blur", [css('filter: "blur(20px)"')], [
  css('backdropFilter: "blur(16px)"'), tw("backdrop-blur-[24px]"),
]);
check("rainbow-gradient", [
  '<div className={active ? "from-cyan-400" : "to-purple-500"} />',
  '<><i className="from-sky-400" /><i className="to-purple-500" /></>',
], [
  '<div className={cx("from-sky-400", active && "to-violet-500")} />',
  '<div className={`from-blue-500 ${active ? "to-violet-500" : "to-blue-600"}`} />',
]);
check("neon-border", [css('border: "1px solid #ddd"'), css('outline: "1px solid red"')], [
  css('borderTopColor: "#8b5cf6"'), css('outline: "2px solid cyan"'),
]);
check("tw-gradient-class", [tw("bg-gradient-to-b from-gray-900 to-gray-800")], [
  tw("bg-gradient-to-r"), tw("bg-linear-to-l from-purple-500 to-blue-500"),
]);
check("radial-or-fixed-bg", [css('background: "#fafafa"')], [
  css('backgroundImage: "radial-gradient(white, black)"'), css('backgroundAttachment: "fixed"'),
]);

check("label-emoji", [p("New")], ['<span>{`New ✨`}</span>']);
check("emoji-as-icon", [p("Q4 2026"), '<div title="✨" />'], ['<>🚀</>', 'const x = "⭐"; <span>{x}</span>']);
check("icon-inconsistent", [
  '<><svg width="16" /><svg width={16} /></>',
  'const a = <svg width="20" />; const b = <svg width="16" />;',
  '<><svg width={size} /><svg width="16" /></>',
], [
  '<><svg width="16" /><svg width={20} /></>',
  '<nav><a><svg strokeWidth={1.5} /></a><a><svg stroke-width="2" /></a></nav>',
]);
check("greeting", [p("Highlights!"), p("Weekly report")], [p("Hello, Ana!"), p("Welcome back, Ana 👋")]);
check("marketing-words", [
  'const data = "supercharge"; <input value={data} />',
  '<code>supercharge</code>',
  '<pre><span>supercharge</span></pre>',
], [p("Unlock more"), '<span>{"super" + "charge"}</span>']);
check("ai-powered", [p("AI summary"), "<div>{/* AI-powered */}</div>"], [
  p("AI-powered search"),
  { code: "<p>\n  AI-powered search\n</p>", errors: [{ messageId: "detected", line: 2, column: 2 }] },
  { code: 'const t = "AI-powered";\n<p>\n  {t}\n</p>', errors: [{ messageId: "detected", line: 3, column: 2 }] },
]);
check("social-proof", [p("Teams")], [p("Trusted by 1,000+ companies")]);
check("hype-number", [p("10x zoom")], [p("100x faster")]);
check("multi-bang", [
  '<div hidden={!active} title="Hello!" />', '<script>{"!foo"}</script>',
], [p("完成！"), p("Done!!")]);
check("placeholder-data", [p("Acmeology"), '<input placeholder="Name" />'], [p("John Doe")]);
check("trailing-period", [p("Details."), "<span>Wait...</span>"], ["<button>Save.</button>"]);
check("long-label", ["<label>Search</label>"], ['<label>{"Search anything..."}</label>']);
check("unqualified-change", [
  p("同比 +12%"), p("-2.5% 环比"), p("+7% vs last month"), '<p>环比 {"+7%"}</p>',
], [
  p("Change +12%"), p("同比 +12% | 成本 -7%"), p("收入 +12%，成本环比 -7%"),
]);

check("heavy-weight", [tw("font-semibold"), css("fontWeight: 600")], [
  css("fontWeight: 700"), tw("md:font-black"),
]);
check("negative-tracking", [css("letterSpacing: 0")], [tw("tracking-[-0.02em]"), css("letterSpacing: -1")]);
check("wide-tracking", [tw("tracking-normal")], [tw("tracking-widest"), css('letterSpacing: "0.2em"')]);
check("uppercase-label", [tw("normal-case")], [tw("uppercase"), css('textTransform: "uppercase"')]);
check("gradient-text", [
  css('backgroundColor: "transparent", borderColor: "transparent"'),
], [css('color: "transparent"'), css('WebkitTextFillColor: "transparent"')]);
check("tw-gradient-text", [tw("text-clip")], [tw("bg-clip-text")]);
check("italic-emphasis", [tw("not-italic")], [tw("italic"), css('fontStyle: "italic"')]);
check("number-format", [
  '<div className="tabular-nums"><span>$1.00</span><span>$2.00</span></div>',
  '<div style={{ fontVariantNumeric: "tabular-nums" }}>$12</div>',
  'const a = <b className="tabular-nums">$2</b>; const b = <b className="tabular-nums">$2.50</b>;',
], [
  p("$12"), '<section className="tabular-nums"><b>$1</b><b>$2.00</b></section>',
]);

check("centered-stack", [tw("flex items-center justify-center")], [
  tw("text-center flex-col flex justify-center items-center"),
]);
check("narrow-column", [tw("max-w-md")], [tw("mx-auto max-w-[480px]")]);
check("too-many-actions", [
  '<main><button /><section><button /><button /></section></main>',
], ['<><button /><button /><button /><button /></>']);
check("rtl-missing", [
  '<html lang="fa" dir="rtl" />', '<html lang="ar" dir={direction} />', '<html lang="en" />',
], ['<html lang="ar-EG" />', '<html lang={"he"} dir="ltr" />']);
check("big-radius", [css("borderRadius: 12")], [tw("rounded-full"), css("borderRadius: 24")]);
check("badge-pill", [tw("rounded-full")], [tw("badge rounded-full")]);
check("stat-decoration", [tw("bar-chart")], [tw("sparkline")]);
check("decorative-nouns", [tw("global")], [tw("orb")]);
check("purple-bg", [css('background: "#222"')], [tw("bg-violet-100"), css('backgroundColor: "#a855f7"')]);
check("heavy-blur-filter", [css('backdropFilter: "blur(40px)"')], [css('filter: "blur(20px)"')]);
check("looping-animation", [tw("animate-none")], [tw("animate-pulse"), css('animation: "move 1s infinite"')]);
check("transition-all", [tw("transition-colors")], [tw("transition-all"), css('transition: "all .2s"')]);
check("transition-layout", [css('transition: "max-content .2s"')], [css('transition: "opacity .2s, width .2s"')]);
check("hover-scale", [tw("scale-105")], [tw("hover:scale-105"), tw("md:hover:scale-[1.02]")]);
check("long-animation", [css('animation: "slide 3s"')], [
  css('animationDuration: "3050ms"'), css('animation: "slide 1s infinite"'),
]);

test("每条规则都有正反例和默认级别", () => {
  assert.deepEqual(new Set(Object.keys(plugin.rules)), covered);
  assert.deepEqual(new Set(Object.keys(recommended)), new Set([...covered].map(id => `unslop/${id}`)));
});
