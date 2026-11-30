import {
  collectStyleRules,
  computeStyle,
  type StyleEnvironment,
} from "./css-cascade.js";
import { allNodes, parseHtml, type HtmlNode } from "./html-dom.js";
import type { Finding } from "./types.js";

const SEMANTIC_HINTS = [
  "badge", "pill", "chip", "tag", "query", "search", "input", "button", "card",
];

function truncate(value: string, maxLength = 120): string {
  const trimmed = value.trim();
  return trimmed.length > maxLength ? `${trimmed.slice(0, maxLength)}...` : trimmed;
}

function finding(
  filepath: string,
  text: string,
  node: HtmlNode,
  pattern: string,
  dimension: string,
  message: string,
  suggestion: string,
): Finding {
  const lines = text.split(/\r?\n/);
  const line = Math.max(1, node.line);
  return {
    file: filepath,
    line,
    dimension,
    severity: "low",
    pattern,
    message,
    suggestion,
    context: truncate(lines[line - 1] ?? "<element>"),
  };
}

function findAll(regex: RegExp, text: string): RegExpExecArray[] {
  const global = regex.global ? regex : new RegExp(regex.source, `${regex.flags}g`);
  return Array.from(text.matchAll(global));
}

export function analyzeHtml(filepath: string, text: string): Finding[] {
  const document = parseHtml(text);
  if (!document?.root) return [];

  const cssRules = collectStyleRules(filepath, text, document);
  const styles = new Map<HtmlNode, StyleEnvironment>();
  const visit = (node: HtmlNode, parent?: StyleEnvironment): void => {
    const environment = computeStyle(node, cssRules, parent);
    styles.set(node, environment);
    for (const child of node.children) visit(child, environment);
  };
  visit(document.root);

  const nodes = allNodes(document);
  const findings: Finding[] = [];

  for (const node of nodes) {
    if (!node.classes().includes("card")) continue;
    if ([...node.descendants()].some((descendant) => descendant.classes().includes("card"))) {
      findings.push(
        finding(
          filepath, text, node, "nested-card-container", "6-Layout",
          "卡片容器内嵌套卡片容器", "减少嵌套层级，用分区和留白表达层级",
        ),
      );
    }
  }

  const headings = nodes.filter((node) => /^h[1-6]$/.test(node.tag));
  for (let index = 0; index + 1 < headings.length; index++) {
    const previous = Number(headings[index].tag[1]);
    const current = Number(headings[index + 1].tag[1]);
    if (current - previous > 1) {
      findings.push(
        finding(
          filepath, text, headings[index + 1], "heading-level-skip", "6-Layout",
          `标题层级从 h${previous} 跳到 h${current}`, "标题层级逐递增，不要跳级",
        ),
      );
    }
  }

  for (const node of nodes) {
    if (node.tag !== "button") continue;
    if (node.textContent().trim()) continue;
    if (node.attrs["aria-label"] || node.attrs.title) continue;
    if ([...node.descendants()].some((child) => child.tag === "svg" || child.tag === "img")) {
      findings.push(
        finding(
          filepath, text, node, "icon-only-button-without-name", "3-Icons",
          "只有图标、没有可访问名称的按钮", "添加 aria-label 或可见文字",
        ),
      );
    }
  }

  for (const node of nodes) {
    const radius = styles.get(node)?.get("border-radius");
    if (!radius) continue;
    const values = findAll(/(\d+)px/g, radius).map((match) => Number(match[1]));
    if (values.some((value) => value >= 24 && value % 4 !== 0)) {
      findings.push(
        finding(
          filepath, text, node, "computed-radius-off-grid", "7-Details",
          "计算样式的圆角不在 4px 网格上", "圆角使用 8/12/16/20/24 等网格值",
        ),
      );
    }
  }

  for (const node of nodes) {
    const classes = node.classes().map((name) => name.toLowerCase());
    if (!classes.some((name) => SEMANTIC_HINTS.some((hint) => name.includes(hint)))) continue;
    const environment = styles.get(node);
    if (!environment) continue;

    const radius = environment.get("border-radius") ?? "";
    if (/(?:9999?px|[2-9]\dpx)/.test(radius)) {
      findings.push(
        finding(
          filepath, text, node, "semantic-pill-radius", "7-Details",
          "语义类名的计算圆角为胶囊形，是 AI UI 典型装饰", "用 4px 网格的圆角，或改为方角",
        ),
      );
    }

    const tracking = environment.get("letter-spacing") ?? "";
    if (/0\.[2-9](?:em|rem)?\b/.test(tracking)) {
      findings.push(
        finding(
          filepath, text, node, "semantic-wide-tracking", "5-Type",
          "语义类名的计算字距过宽", "控制字距在 0.02em 以内",
        ),
      );
    }

    const background =
      environment.get("background-image") ?? environment.get("background") ?? "";
    if (background.toLowerCase().includes("radial-gradient")) {
      findings.push(
        finding(
          filepath, text, node, "semantic-radial-gradient", "8-Visuals",
          "语义类名的背景含 radial-gradient 装饰", "用纯色或中性色阶代替",
        ),
      );
    }
  }

  return findings;
}
