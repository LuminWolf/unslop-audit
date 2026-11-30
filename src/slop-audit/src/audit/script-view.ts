import { loadGrammar, loadParserClass } from "./grammar.js";
import type { ScanView } from "./types.js";
import {
  indexSource,
  lineStarts,
  nodeCharStart,
  nodeText,
  type SourceIndex,
} from "./view.js";

const STATIC_FRAGMENTS = new Set(["string_fragment", "escape_sequence"]);

function collectFragments(
  node: any,
  index: SourceIndex,
  fragments: Array<[string, number]>,
): void {
  if (!node) return;
  if (node.type === "string" || node.type === "template_string") {
    let parts: string[] = [];
    let start = -1;
    const flush = (): void => {
      if (start < 0 || !parts.length) return;
      const content = parts
        .join("")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
      fragments.push([`<text>${content}</text>`, start]);
      parts = [];
      start = -1;
    };
    for (const child of node.children ?? []) {
      if (STATIC_FRAGMENTS.has(child.type)) {
        if (start < 0) start = nodeCharStart(child, index);
        parts.push(nodeText(child, index));
      } else {
        flush();
      }
    }
    flush();
    return;
  }
  for (const child of node.namedChildren ?? node.children ?? []) {
    if (child?.type === "template_substitution" || child?.isNamed === false) continue;
    collectFragments(child, index, fragments);
  }
}

/** 脚本文案视图：只暴露字符串/模板字符串的静态片段，其余代码屏蔽为空格。 */
export function buildScriptView(text: string): ScanView | null {
  try {
    const parserClass = loadParserClass();
    const language = loadGrammar("tree-sitter-typescript", ["typescript", "ts"]);
    if (!parserClass || !language) return null;

    const parser = new parserClass();
    parser.setLanguage(language);
    const tree = parser.parse(text);
    if (tree.rootNode.hasError) return null;

    const index = indexSource(text);
    const fragments: Array<[string, number]> = [];
    collectFragments(tree.rootNode, index, fragments);

    const chars: string[] = text.split("").map((char) =>
      char === "\r" || char === "\n" ? char : " ",
    );
    const offsets: number[] = Array.from(
      { length: text.length },
      (_, position) => position,
    );
    for (const [fragment, sourceOffset] of fragments) {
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
