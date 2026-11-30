import { dirname, resolve, sep } from "node:path";
import { readFileSync } from "node:fs";

import type { HtmlDocument, HtmlNode } from "./html-dom.js";
import { maskComments } from "./matching.js";
import { loadGrammar, loadParserClass } from "./grammar.js";
import { indexSource, nodeText, type SourceIndex } from "./view.js";

const INHERITED = [
  "color", "font-family", "font-size", "font-weight", "letter-spacing",
  "line-height", "text-align", "direction",
];
const LINK_RE =
  /<link\b[^>]*\brel\s*=\s*["']stylesheet["'][^>]*\bhref\s*=\s*["']([^"']+)["']/gi;

export interface CssDeclaration {
  prop: string;
  value: string;
  important: boolean;
}

export interface CssRule {
  selector: string;
  declarations: CssDeclaration[];
  specificity: [number, number, number];
  order: number;
}

export class StyleEnvironment {
  readonly values = new Map<string, string>();

  get(prop: string): string | undefined {
    return this.values.get(prop);
  }
}

function findAll(regex: RegExp, text: string): RegExpExecArray[] {
  const global = regex.global ? regex : new RegExp(regex.source, `${regex.flags}g`);
  return Array.from(text.matchAll(global));
}

function declarations(body: string): CssDeclaration[] {
  const result: CssDeclaration[] = [];
  for (const part of body.split(";")) {
    if (!part.includes(":")) continue;
    const separator = part.indexOf(":");
    const prop = part.slice(0, separator).trim().toLowerCase();
    const rawValue = part.slice(separator + 1);
    const important = /!important\s*$/i.test(rawValue);
    const value = rawValue.replace(/!important\s*$/i, "").trim();
    result.push({ prop, value, important });
  }
  return result;
}

function specificity(selector: string): [number, number, number] {
  const ids = findAll(/#[\w-]+/g, selector).length;
  const classes = findAll(/\.[\w-]+/g, selector).length;
  const tags = /^[a-zA-Z][\w-]*/.test(selector) ? 1 : 0;
  return [ids, classes, tags];
}

function walk(node: any, index: SourceIndex, blocks: Array<[string, string]>): void {
  if (node.type === "rule_set" || node.type === "rule") {
    const raw = nodeText(node, index);
    const opening = raw.indexOf("{");
    const closing = raw.lastIndexOf("}");
    if (opening >= 0 && closing > opening) {
      blocks.push([raw.slice(0, opening).trim(), raw.slice(opening + 1, closing)]);
    }
  }
  for (const child of node.namedChildren ?? []) walk(child, index, blocks);
}

function ruleTexts(text: string): Array<[string, string]> {
  const ParserClass = loadParserClass();
  const language = loadGrammar("tree-sitter-css", ["css", "CSS"]);
  if (ParserClass && language) {
    try {
      const parser = new ParserClass();
      parser.setLanguage(language);
      const tree = parser.parse(maskComments(text));
      const blocks: Array<[string, string]> = [];
      walk(tree.rootNode, indexSource(maskComments(text)), blocks);
      if (blocks.length) return blocks;
    } catch {
      // grammar 解析失败时回退到正则提取
    }
  }
  const masked = maskComments(text);
  return findAll(/([^{}]+)\{([^{}]*)\}/gs, masked).map((match) => [
    match[1].trim(),
    match[2],
  ]);
}

export function parseCss(text: string, baseOrder = 0): CssRule[] {
  const rules: CssRule[] = [];
  for (const [selector, body] of ruleTexts(text)) {
    if (!selector || selector.startsWith("@") || selector.startsWith(":")) continue;
    const decls = declarations(body);
    if (decls.length) {
      rules.push({
        selector,
        declarations: decls,
        specificity: specificity(selector),
        order: baseOrder + rules.length,
      });
    }
  }
  return rules;
}

function selectorMatches(selector: string, node: HtmlNode): boolean {
  for (const group of selector.split(",")) {
    const trimmed = group.trim();
    if (!trimmed || /[>+~*]|\s/.test(trimmed)) continue;
    const ids = findAll(/#([\w-]+)/g, trimmed).map((match) => match[1]);
    const classes = findAll(/\.([\w-]+)/g, trimmed).map((match) => match[1]);
    const tag = trimmed.match(/^[a-zA-Z][\w-]*/);
    if (ids.length && ids.some((value) => node.attrs.id !== value)) continue;
    if (classes.length && classes.some((value) => !node.classes().includes(value))) continue;
    if (tag && tag[0].toLowerCase() !== node.tag) continue;
    return true;
  }
  return false;
}

export function collectStyleRules(
  htmlPath: string,
  htmlText: string,
  document: HtmlDocument,
): CssRule[] {
  const rules: CssRule[] = [];
  for (const [css] of document.styleBlocks) {
    rules.push(...parseCss(css, rules.length));
  }

  const htmlDir = resolve(dirname(htmlPath));
  for (const match of htmlText.matchAll(LINK_RE)) {
    const href = match[1];
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//")) continue;
    const stylesheet = resolve(htmlDir, href);
    if (stylesheet !== htmlDir && !stylesheet.startsWith(htmlDir + sep)) continue;
    try {
      rules.push(...parseCss(readFileSync(stylesheet, "utf8"), rules.length));
    } catch {
      // 本地样式表不可读时跳过
    }
  }
  return rules;
}

type Candidate = [boolean, [number, number, number], number, string];

function compareKeys(left: Candidate, right: Candidate): number {
  if (left[0] !== right[0]) return left[0] ? 1 : -1;
  for (let index = 0; index < 3; index++) {
    if (left[1][index] !== right[1][index]) return left[1][index] - right[1][index];
  }
  return left[2] - right[2];
}

export function computeStyle(
  node: HtmlNode,
  rules: CssRule[],
  parent?: StyleEnvironment,
): StyleEnvironment {
  const env = new StyleEnvironment();
  if (parent) {
    for (const prop of INHERITED) {
      const value = parent.get(prop);
      if (value !== undefined) env.values.set(prop, value);
    }
  }

  const candidates = new Map<string, Candidate>();
  for (const cssRule of rules) {
    if (!selectorMatches(cssRule.selector, node)) continue;
    for (const declaration of cssRule.declarations) {
      const key: Candidate = [
        declaration.important,
        cssRule.specificity,
        cssRule.order,
        declaration.value,
      ];
      const current = candidates.get(declaration.prop);
      if (!current || compareKeys(key, current) >= 0) {
        candidates.set(declaration.prop, key);
      }
    }
  }

  for (const declaration of declarations(node.attrs.style ?? "")) {
    candidates.set(declaration.prop, [
      declaration.important,
      [1000, 1000, 1000],
      10 ** 9,
      declaration.value,
    ]);
  }

  for (const [prop, candidate] of candidates) env.values.set(prop, candidate[3]);
  return env;
}
