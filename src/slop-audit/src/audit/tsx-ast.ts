import { loadGrammar, loadParserClass } from "./grammar.js";
import type { ScanView } from "./types.js";
import {
  byteStartOf,
  indexSource,
  lineStarts,
  nodeCharStart,
  nodeText,
  type SourceIndex,
} from "./view.js";

const CLASS_FNS = new Set(["cx", "clsx", "classnames", "cn", "classNames"]);
const LENGTH_PROPS = new Set([
  "gap", "row-gap", "column-gap",
  "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "padding-inline", "padding-block",
  "margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
  "margin-inline", "margin-block",
  "height", "width", "min-height", "max-height", "min-width", "max-width",
  "top", "right", "bottom", "left", "inset", "border-radius", "font-size",
]);
const MAX_DEPTH = 12;

const QUERY_SOURCE = `
(variable_declarator
  name: (identifier) @binding_name
  value: (_) @binding_value)

[
  (jsx_element)
  (jsx_self_closing_element)
] @jsx
`;

type CaptureMap = Record<string, any[]>;

function capturesOf(raw: any): CaptureMap {
  if (!raw) return {};
  // tree-sitter 0.25 返回 { pattern, captures: [{ name, node }] }；
  // 旧绑定返回 [pattern, { name: Node[] }]，两种形态都兼容。
  const source = Array.isArray(raw) ? raw[1] : (raw.captures ?? raw);
  if (!source) return {};
  if (!Array.isArray(source)) return source as CaptureMap;
  const captures: CaptureMap = {};
  for (const entry of source) {
    if (entry?.name) (captures[entry.name] ??= []).push(entry.node);
  }
  return captures;
}

function namedChildren(node: any): any[] {
  return (node?.namedChildren ?? []).filter((child: any) => child.isNamed);
}

function fieldChild(node: any, name: string): any | null {
  return node?.childForFieldName?.(name) ?? node?.childByFieldName?.(name) ?? null;
}

function unwrap(node: any | null): any | null {
  let current = node;
  while (current && ["jsx_expression", "parenthesized_expression"].includes(current.type)) {
    const children = namedChildren(current);
    if (children.length !== 1) return null;
    current = children[0];
  }
  return current;
}

function decodeEscape(raw: string): string {
  let output = "";
  for (let index = 0; index < raw.length; index++) {
    if (raw[index] !== "\\" || index + 1 >= raw.length) {
      output += raw[index];
      continue;
    }
    const next = raw[++index];
    if (next === "u") {
      const hex = raw.slice(index + 1, index + 5);
      if (/^[0-9a-fA-F]{4}$/.test(hex)) {
        output += String.fromCharCode(Number.parseInt(hex, 16));
        index += 4;
      } else {
        output += "\\u";
      }
    } else if (next === "x") {
      const hex = raw.slice(index + 1, index + 3);
      if (/^[0-9a-fA-F]{2}$/.test(hex)) {
        output += String.fromCharCode(Number.parseInt(hex, 16));
        index += 2;
      } else {
        output += "\\x";
      }
    } else {
      output += { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", "0": "\0" }[next as "n"] ?? next;
    }
  }
  return output;
}

function resolveExpr(
  node: any | null | undefined,
  index: SourceIndex,
  bindings: Map<string, any>,
  depth = 0,
  seen: Set<string> = new Set(),
): string | null {
  if (!node || depth > MAX_DEPTH) return null;
  const resolved = unwrap(node);
  if (!resolved) return null;
  const kind = resolved.type;

  if (kind === "string" || kind === "template_string") {
    const parts: string[] = [];
    for (const child of resolved.children ?? []) {
      if (child.type === "string_fragment") {
        parts.push(nodeText(child, index));
      } else if (child.type === "escape_sequence") {
        parts.push(decodeEscape(nodeText(child, index)));
      } else if (kind === "template_string" && child.type === "template_substitution") {
        const expressions = namedChildren(child);
        if (!expressions.length) return null;
        const value = resolveExpr(expressions[0], index, bindings, depth + 1, seen);
        if (value === null) return null;
        parts.push(value);
      }
    }
    return parts.join("");
  }

  if (kind === "identifier") {
    const name = nodeText(resolved, index);
    if (seen.has(name) || !bindings.has(name)) return null;
    return resolveExpr(bindings.get(name), index, bindings, depth + 1, new Set([...seen, name]));
  }

  if (kind === "number") return nodeText(resolved, index);

  if (kind === "call_expression") {
    const children = namedChildren(resolved);
    if (children.length < 2 || children[0].type !== "identifier") return null;
    if (!CLASS_FNS.has(nodeText(children[0], index))) return null;
    const argumentsNode = fieldChild(resolved, "arguments") ?? children[1];
    const parts: string[] = [];
    for (const argument of namedChildren(argumentsNode)) {
      const value = resolveExpr(argument, index, bindings, depth + 1, seen);
      if (value === null) return null;
      parts.push(value);
    }
    return parts.join(" ");
  }

  if (kind === "array") {
    const parts: string[] = [];
    for (const element of namedChildren(resolved)) {
      const value = resolveExpr(element, index, bindings, depth + 1, seen);
      if (value === null) return null;
      parts.push(value);
    }
    return parts.join(" ");
  }

  if (kind === "binary_expression") {
    const operators = (resolved.children ?? []).filter((child: any) => !child.isNamed);
    const operator = operators[0]?.type ?? "";
    const operands = namedChildren(resolved);
    if (operator === "+" && operands.length === 2) {
      const left = resolveExpr(operands[0], index, bindings, depth + 1, seen);
      const right = resolveExpr(operands[1], index, bindings, depth + 1, seen);
      return left === null || right === null ? null : left + right;
    }
    if (operator === "&&" || operator === "||") {
      const parts: string[] = [];
      for (const operand of operands) {
        const value = resolveExpr(operand, index, bindings, depth + 1, seen);
        if (value !== null) parts.push(value);
      }
      return parts.length ? parts.join(" ") : null;
    }
    return null;
  }

  if (kind === "ternary_expression") {
    const operands = namedChildren(resolved);
    if (operands.length !== 3) return null;
    const parts: string[] = [];
    for (const branch of operands.slice(1)) {
      const value = resolveExpr(branch, index, bindings, depth + 1, seen);
      if (value !== null) parts.push(value);
    }
    return parts.length ? parts.join(" ") : null;
  }

  return null;
}

function camelToKebab(name: string): string {
  return name.replace(/(?<!^)(?=[A-Z])/g, "-").toLowerCase();
}

function resolvePair(pair: any, index: SourceIndex, bindings: Map<string, any>): string | null {
  const children = namedChildren(pair);
  if (children.length < 2) return null;
  const prop = camelToKebab(nodeText(children[0], index));
  const resolved = unwrap(children[children.length - 1]);
  if (!resolved) return null;
  let value: string | null;
  if (resolved.type === "number") {
    value = nodeText(resolved, index);
    if (value !== "0" && LENGTH_PROPS.has(prop)) value += "px";
  } else {
    value = resolveExpr(resolved, index, bindings);
  }
  return value === null ? null : `${prop}: ${value}`;
}

export class TsxBuilder {
  private readonly parserClass: any;
  private readonly language: any;
  private readonly query: any;
  readonly available: boolean;

  constructor() {
    this.parserClass = loadParserClass();
    this.language = loadGrammar("tree-sitter-typescript", ["tsx", "TSX"]);
    const grammar = this.language?.tsx ?? this.language?.TSX ?? this.language;
    const QueryClass = this.parserClass?.Query;
    this.available = Boolean(this.parserClass && grammar && QueryClass);
    if (this.available) {
      this.query = new QueryClass(grammar, QUERY_SOURCE);
    }
  }

  private emitJsx(
    node: any,
    index: SourceIndex,
    bindings: Map<string, any>,
    fragments: Array<[string, number]>,
  ): void {
    const opening =
      node.type === "jsx_self_closing_element"
        ? node
        : (node.children ?? []).find((child: any) => child.type === "jsx_opening_element");
    if (!opening) return;

    const nameNode = fieldChild(opening, "name");
    const tag = nameNode ? nodeText(nameNode, index) : "div";

    for (const attribute of opening.children ?? []) {
      if (attribute.type !== "jsx_attribute") continue;
      const children = namedChildren(attribute);
      if (children.length < 2) continue;
      const attributeName = nodeText(children[0], index);
      const valueNode = children[children.length - 1];
      if (attributeName === "className") {
        const value = resolveExpr(valueNode, index, bindings);
        if (value !== null) {
          fragments.push([`class="${value}"`, nodeCharStart(valueNode, index)]);
        }
      } else if (attributeName === "style") {
        const objectNode = unwrap(valueNode);
        if (!objectNode || objectNode.type !== "object") continue;
        for (const pair of objectNode.children ?? []) {
          if (pair.type !== "pair") continue;
          const declaration = resolvePair(pair, index, bindings);
          if (declaration !== null) {
            fragments.push([declaration, nodeCharStart(pair, index)]);
          }
        }
      }
    }

    if (node.type !== "jsx_element") return;
    const parts: string[] = [];
    for (const child of node.children ?? []) {
      if (child.type === "jsx_text") {
        parts.push(nodeText(child, index));
      } else if (child.type === "jsx_expression") {
        const value = resolveExpr(child, index, bindings);
        if (value !== null) parts.push(value);
      }
    }
    const content = parts.join("").trim();
    if (!content) return;
    fragments.push([
      `<${tag}>${content.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</${tag}>`,
      nodeCharStart(node, index),
    ]);
  }

  private collect(
    root: any,
    index: SourceIndex,
    bindings: Map<string, any>,
    fragments: Array<[string, number]>,
  ): void {
    const matches: CaptureMap[] = (this.query.matches(root) as any[]).map(capturesOf);
    const minStart = (captures: CaptureMap) =>
      Math.min(
        ...Object.values(captures)
          .flat()
          .map((node) => byteStartOf(node)),
      );
    matches.sort((left, right) => minStart(left) - minStart(right));
    for (const captures of matches) {
      if (captures.binding_name?.length && captures.binding_value?.length) {
        const name = nodeText(captures.binding_name[0], index);
        if (!bindings.has(name)) bindings.set(name, captures.binding_value[0]);
      } else if (captures.jsx?.length) {
        this.emitJsx(captures.jsx[0], index, bindings, fragments);
      }
    }
  }

  /** AST 视图不可用（未安装依赖、语法错误等）时返回 null 以触发回退。 */
  buildTsxView(text: string): ScanView | null {
    if (!this.available) return null;
    try {
      const parser = new this.parserClass();
      const grammar = this.language?.tsx ?? this.language?.TSX ?? this.language;
      parser.setLanguage(grammar);
      const tree = parser.parse(text);
      if (tree.rootNode.hasError) return null;

      const index = indexSource(text);
      const bindings = new Map<string, any>();
      const fragments: Array<[string, number]> = [];
      this.collect(tree.rootNode, index, bindings, fragments);

      const chars: string[] = text.split("").map((char) => (char === "\r" || char === "\n" ? char : " "));
      const offsets: number[] = Array.from({ length: text.length }, (_, position) => position);
      for (const [fragment, sourceOffset] of fragments) {
        // 每个片段独立成行，避免全文正则跨越片段边界产生误匹配。
        offsets.push(sourceOffset);
        chars.push("\n");
        for (const char of fragment.split("")) {
          offsets.push(sourceOffset);
          chars.push(char);
        }
      }
      return {
        text: chars.join(""),
        source: text,
        offsets,
        lineStarts: lineStarts(text),
      };
    } catch {
      return null;
    }
  }
}
