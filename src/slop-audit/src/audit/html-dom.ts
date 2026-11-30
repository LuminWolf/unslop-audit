import { loadGrammar, loadParserClass } from "./grammar.js";
import { charRangeOf, indexSource, lineOf, lineStarts, nodeText, type SourceIndex } from "./view.js";

const ATTR_RE = /([:@\w.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;

export class HtmlNode {
  attrs: Record<string, string> = {};
  children: HtmlNode[] = [];
  parent: HtmlNode | null = null;
  text = "";

  constructor(
    readonly tag: string,
    readonly start: number,
    readonly end: number,
    readonly line: number,
  ) {}

  classes(): string[] {
    return (this.attrs.class ?? "").split(/\s+/).filter(Boolean);
  }

  *descendants(): Generator<HtmlNode> {
    for (const child of this.children) {
      yield child;
      yield* child.descendants();
    }
  }

  textContent(): string {
    return this.text + Array.from(this.children, (child) => child.textContent()).join("");
  }
}

export interface HtmlDocument {
  root: HtmlNode | null;
  styleBlocks: Array<[string, number]>;
}

function tagName(node: any, index: SourceIndex): string {
  if (node.type === "style_element") return "style";
  if (node.type === "script_element") return "script";
  const nameNode = node.childForFieldName?.("name") ?? node.childByFieldName?.("name");
  if (nameNode) return nodeText(nameNode, index);
  for (const child of node.namedChildren ?? []) {
    if (["tag_name", "style_element", "script_element"].includes(child.type)) {
      return nodeText(child, index);
    }
  }
  return node.type;
}

function attributes(startTag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of startTag.matchAll(ATTR_RE)) {
    attrs[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? "";
  }
  return attrs;
}

export function parseHtml(text: string): HtmlDocument | null {
  const ParserClass = loadParserClass();
  const language = loadGrammar("tree-sitter-html", ["html", "HTML"]);
  if (!ParserClass || !language) return null;

  try {
    const parser = new ParserClass();
    parser.setLanguage(language);
    const tree = parser.parse(text);
    const index = indexSource(text);
    const starts = lineStarts(text);
    const styleBlocks: Array<[string, number]> = [];
    let root: HtmlNode | null = null;

    const visit = (node: any, parent: HtmlNode | null): void => {
      const nodeType = node.type;
      if (nodeType === "comment") return;
      if (nodeType === "text") {
        if (parent) parent.text += nodeText(node, index);
        return;
      }

      const isElement =
        nodeType.includes("element") ||
        nodeType === "style_element" ||
        nodeType === "script_element";
      if (!isElement) {
        for (const child of node.namedChildren ?? []) visit(child, parent);
        return;
      }

      const [start, end] = charRangeOf(node, index);
      const element = new HtmlNode(tagName(node, index).toLowerCase(), start, end, lineOf(starts, start));
      let startTag = "";
      for (const child of node.namedChildren ?? []) {
        if (["start_tag", "self_closing_tag"].includes(child.type)) {
          startTag = nodeText(child, index);
          break;
        }
      }
      if (!startTag) {
        const head = nodeText(node, index);
        const closing = head.indexOf(">");
        startTag = closing >= 0 ? head.slice(0, closing + 1) : head;
      }
      element.attrs = attributes(startTag);
      element.parent = parent;
      if (parent) parent.children.push(element);
      else root = element;

      if (element.tag === "style") {
        const match = nodeText(node, index).match(/>\s*(.*?)\s*<\/style\s*>/is);
        if (match) styleBlocks.push([match[1], element.line]);
      }

      for (const child of node.namedChildren ?? []) {
        if (["start_tag", "end_tag", "self_closing_tag"].includes(child.type)) continue;
        visit(child, element);
      }
    };

    for (const child of tree.rootNode.namedChildren ?? []) visit(child, null);
    return { root, styleBlocks };
  } catch {
    return null;
  }
}

export function allNodes(document: HtmlDocument): HtmlNode[] {
  if (!document.root) return [];
  return [document.root, ...document.root.descendants()];
}
