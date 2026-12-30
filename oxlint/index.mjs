import { checks } from "./checks.mjs";
import { classes, copy, declarations } from "./jsx.mjs";
import { structure } from "./structure.mjs";

function visitors(check, source, report) {
  if (check.create) return check.create(source, report);

  if (check.text) {
    const inspect = element => {
      const tag = element.openingElement?.name.name;
      for (const { node, text } of copy(element, source)) {
        if (check.text(text.trim(), tag)) report(node);
      }
    };
    return { JSXElement: inspect, JSXFragment: inspect };
  }

  return {
    JSXAttribute(attr) {
      const name = attr.name.name;
      if (check.classes && (name === "className" || name === "class")) {
        if (classes(attr, source).some(({ tokens, raw }) => check.classes(tokens, raw))) report(attr);
      }
      if (check.style && name === "style") {
        for (const entry of declarations(attr, source)) {
          if (!check.style(entry.name, entry.value)) continue;
          report(entry.node);
          // 外部常量的多个声明共享同一个 JSX 使用点。
          if (entry.node === attr) break;
        }
      }
    },
  };
}

function rule(check) {
  return {
    meta: {
      type: "suggestion",
      docs: { description: check.message },
      schema: [],
      messages: { detected: check.message },
    },
    create(context) {
      const source = context.sourceCode;
      return visitors(check, source, node => {
        if (node.type !== "JSXText") {
          context.report({ node, messageId: "detected" });
          return;
        }
        // 多行 JSXText 的开头通常是上一行标签后的换行符。
        const raw = source.getText(node);
        const start = node.range[0] + raw.length - raw.trimStart().length;
        const end = node.range[0] + raw.trimEnd().length;
        const loc = { start: source.getLocFromIndex(start), end: source.getLocFromIndex(end) };
        context.report({ loc, messageId: "detected" });
      });
    },
  };
}

const entries = Object.entries({ ...checks, ...structure });
export const recommended = Object.fromEntries(entries.map(([id, { level }]) =>
  [`unslop/${id}`, level === "critical" || level === "high" ? "error" : "warn"]));

export default {
  meta: { name: "unslop" },
  rules: Object.fromEntries(entries.map(([id, check]) => [id, rule(check)])),
};
