import type { Guard, MatcherLike, ScanView } from "./types.js";

// DOTALL + IGNORECASE，与 Python 的 re.DOTALL | re.IGNORECASE 对齐。
export const CLASS_ATTR = /(?:class|className)\s*=\s*(["'])(.*?)\1/isgd;

function target(input: ScanView | string): string {
  return typeof input === "string" ? input : input.text;
}

/** 全文正则匹配器，可带语境谓词；guard 返回 false 时丢弃命中。 */
export class Matcher implements MatcherLike {
  readonly regex: RegExp;

  constructor(pattern: string, flags = "i", readonly guard?: Guard) {
    this.regex = new RegExp(pattern, flags.includes("g") ? flags : `${flags}g`);
  }

  find(input: ScanView | string): Array<[number, number]> {
    const text = target(input);
    const found: Array<[number, number]> = [];
    for (const match of text.matchAll(this.regex)) {
      if (this.guard && !this.guard(text, match)) continue;
      found.push([match.index ?? 0, (match.index ?? 0) + match[0].length]);
    }
    return found;
  }
}

/** 只在 class="..." / className="..." 属性值内匹配。 */
export class ClassMatcher implements MatcherLike {
  readonly regex: RegExp;

  constructor(pattern: string, readonly guard?: Guard) {
    this.regex = new RegExp(pattern, "ig");
  }

  find(input: ScanView | string): Array<[number, number]> {
    const text = target(input);
    const found: Array<[number, number]> = [];
    for (const attribute of text.matchAll(CLASS_ATTR)) {
      const value = attribute[2] ?? "";
      const indices = (attribute as RegExpExecArray & {
        indices?: Array<[number, number] | undefined>;
      }).indices;
      const base = indices?.[2]?.[0] ??
        (attribute.index ?? 0) + attribute[0].indexOf(value);
      for (const match of value.matchAll(this.regex)) {
        if (this.guard && !this.guard(value, match)) continue;
        found.push([base + (match.index ?? 0), base + (match.index ?? 0) + match[0].length]);
      }
    }
    return found;
  }
}

/** 把 CSS / HTML 注释替换成等长空格，保留换行和行列位置。 */
export function maskComments(text: string): string {
  if (!text.includes("/*") && !text.includes("<!--")) return text;
  // 按 UTF-16 码元逐位替换，保持与 JS 正则索引、源文件长度一致。
  const chars = text.split("");
  for (const match of text.matchAll(/\/\*.*?\*\/|<!--.*?-->/gs)) {
    for (let index = match.index ?? 0; index < (match.index ?? 0) + match[0].length; index++) {
      if (chars[index] !== "\r" && chars[index] !== "\n") chars[index] = " ";
    }
  }
  return chars.join("");
}
