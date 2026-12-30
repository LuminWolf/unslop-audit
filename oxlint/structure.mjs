import { attribute, attributeValue, classes, copy, declarations } from "./jsx.mjs";

function elements(visit) {
  return { JSXElement: visit, JSXFragment: visit };
}

// 限定在同一棵 JSX 树，避免把同一文件里的两个组件放在一起比较。
function rootOf(node) {
  while (node.parent?.type === "JSXElement" || node.parent?.type === "JSXFragment") {
    node = node.parent;
  }
  return node;
}

function tabular(element, source) {
  const root = rootOf(element);
  for (let node = element; node; node = node.parent) {
    const opening = node.openingElement;
    const attr = attribute(opening, "className") ?? attribute(opening, "class");
    if (attr && classes(attr, source).some(({ tokens }) => tokens.includes("tabular-nums"))) return true;
    const style = attribute(opening, "style");
    if (style && declarations(style, source).some(({ name, value }) =>
      name === "font-variant-numeric" && /\btabular-nums\b/.test(value))) return true;
    if (node === root) break;
  }
  return false;
}

export const structure = {
  "icon-inconsistent": {
    level: "medium",
    message: "请统一同一组 SVG 图标的尺寸和描边宽度。",
    create(source, report) {
      const groups = new WeakMap();
      return {
        JSXElement(element) {
          const opening = element.openingElement;
          if (opening.name.name !== "svg") return;
          const root = rootOf(element);
          const first = groups.get(root) ?? {};
          const width = attributeValue(opening, "width", source);
          const stroke = attributeValue(opening, "strokeWidth", source) ??
            attributeValue(opening, "stroke-width", source);
          for (const [key, value] of Object.entries({ width, stroke })) {
            if (!/^\d+(?:\.\d+)?$/.test(value)) continue;
            first[key] ??= Number(value);
            if (first[key] !== Number(value)) {
              report(opening);
              break;
            }
          }
          groups.set(root, first);
        },
      };
    },
  },
  "number-format": {
    level: "medium",
    message: "请为金额启用 tabular-nums 并统一小数位数。",
    create(source, report) {
      const precision = new WeakMap();
      return elements(element => {
        for (const { node, text } of copy(element, source)) {
          for (const match of text.matchAll(/\$\s*\d[\d,]*(?:\.(\d+))?/g)) {
            const root = rootOf(element);
            const digits = match[1]?.length ?? 0;
            if (!precision.has(root)) precision.set(root, digits);
            if (precision.get(root) !== digits || !tabular(element, source)) {
              report(node);
              break;
            }
          }
        }
      });
    },
  },
  "too-many-actions": {
    level: "medium",
    message: "请精简并排按钮，保留一个主操作和至多一个次操作。",
    create(_, report) {
      return elements(element => {
        let count = 0;
        for (const child of element.children) {
          if (child.openingElement?.name.name === "button" && ++count === 3) {
            report(child.openingElement);
            break;
          }
        }
      });
    },
  },
  "rtl-missing": {
    level: "high",
    message: '请为从右向左书写的页面设置 dir="rtl"。',
    create(source, report) {
      return {
        JSXOpeningElement(opening) {
          if (opening.name.name !== "html") return;
          if (!/^(?:ar|fa|ur|he)(?:-|$)/i.test(attributeValue(opening, "lang", source))) return;
          const dir = attribute(opening, "dir");
          const value = attributeValue(opening, "dir", source);
          if (dir && (value === undefined || /^rtl$/i.test(value))) return;
          if (!dir && opening.attributes.some(attr => attr.type === "JSXSpreadAttribute")) return;
          report(opening);
        },
      };
    },
  },
};
