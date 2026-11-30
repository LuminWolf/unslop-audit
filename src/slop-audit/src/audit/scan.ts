import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";

import { analyzeHtml } from "./dom-rules.js";
import { RULES } from "./rules.js";
import { buildScriptView } from "./script-view.js";
import { TsxBuilder } from "./tsx-ast.js";
import {
  EMOJI_RE,
  SKIP_DIRS,
  SUPPORTED_EXTS,
  type Finding,
  type Rule,
  type ScanView,
} from "./types.js";
import { lineOf, makeTextView, sourceSpan } from "./view.js";

function warn(message: string): void {
  process.stderr.write(`WARNING: ${message}\n`);
}

export function collectFiles(target: string): string[] {
  const path = statSync(target, { throwIfNoEntry: false });
  if (path?.isFile()) return [target];
  if (!path?.isDirectory()) return [];

  const files: string[] = [];
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const fullPath = join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && SUPPORTED_EXTS.has(extname(entry.name).toLowerCase())) {
        files.push(fullPath);
      }
    }
  };
  walk(target);
  return Array.from(new Set(files)).sort();
}

export function truncate(text: string, maxLength = 120): string {
  const trimmed = text.trim();
  return trimmed.length > maxLength ? `${trimmed.slice(0, maxLength)}...` : trimmed;
}

export class Scanner {
  private builder: TsxBuilder | null = null;

  private getBuilder(): TsxBuilder {
    this.builder ??= new TsxBuilder();
    return this.builder;
  }

  fromSource(text: string): ScanView {
    return makeTextView(text);
  }

  fromTsx(text: string): ScanView | null {
    try {
      return this.getBuilder().buildTsxView(text);
    } catch {
      return null;
    }
  }

  fromScript(text: string): ScanView | null {
    return buildScriptView(text);
  }

  scanFile(filepath: string, rules: Rule[] = RULES): Finding[] {
    const findings: Finding[] = [];
    let text: string;
    try {
      text = readFileSync(filepath, "utf8");
    } catch {
      return findings;
    }

    const suffix = extname(filepath).toLowerCase();
    let view: ScanView;
    if ([".tsx", ".jsx"].includes(suffix)) {
      const astView = this.fromTsx(text);
      if (astView) {
        view = astView;
      } else {
        warn(`TSX AST 视图不可用，回退到文本视图: ${filepath}`);
        view = this.fromSource(text);
      }
    } else if ([".ts", ".js"].includes(suffix)) {
      const scriptView = this.fromScript(text);
      if (scriptView) {
        view = scriptView;
      } else {
        warn(`脚本 AST 视图不可用，回退到文本视图: ${filepath}`);
        view = this.fromSource(text);
      }
    } else {
      view = this.fromSource(text);
    }

    const lines = text.split(/\r?\n/);
    for (const rule of rules) {
      const seen = new Set<string>();
      for (const matcher of rule.matchers) {
        try {
          for (const [start, end] of matcher.find(view)) {
            const [sourceStart, sourceEnd] = sourceSpan(view, start, end);
            seen.add(`${sourceStart}|${sourceEnd}`);
          }
        } catch (error) {
          warn(`matcher failed in rule ${rule.name}: ${String(error)}`);
        }
      }
      const spans = Array.from(seen)
        .map((key) => key.split("|").map(Number) as [number, number])
        .sort((left, right) => left[0] - right[0] || left[1] - right[1]);
      for (const [sourceStart, sourceEnd] of spans) {
        const line = lineOf(view.lineStarts, sourceStart);
        const context =
          lines[line - 1] ?? text.slice(sourceStart, sourceEnd);
        findings.push({
          file: filepath,
          line,
          dimension: rule.dimension,
          severity: rule.severity,
          pattern: rule.name,
          message: rule.message,
          suggestion: rule.suggestion,
          context: truncate(context),
        });
      }
    }

    const emojiByLine = new Map<number, string[]>();
    for (const match of textMatchAll(EMOJI_RE, view.text)) {
      const [sourceStart] = sourceSpan(view, match.index ?? 0, match.index + match[0].length);
      const line = lineOf(view.lineStarts, sourceStart);
      emojiByLine.set(line, [...(emojiByLine.get(line) ?? []), match[0]]);
    }
    for (const line of Array.from(emojiByLine.keys()).sort((a, b) => a - b)) {
      const hits = emojiByLine.get(line) ?? [];
      findings.push({
        file: filepath,
        line,
        dimension: "3-Icons",
        severity: "high",
        pattern: "emoji-as-icon",
        message: "检测到 emoji 装饰字符: " + hits.slice(0, 5).join(" "),
        suggestion: "替换为统一图标库的线性图标",
        context: truncate(lines[line - 1] ?? ""),
      });
    }

    if ([".html", ".htm"].includes(suffix)) {
      try {
        findings.push(...analyzeHtml(filepath, text));
      } catch (error) {
        // 结构分析失败不影响文本扫描；INFO 只写日志，不输出到控制台。
        void error;
      }
    }

    return findings;
  }
}

function textMatchAll(regex: RegExp, text: string): RegExpExecArray[] {
  return Array.from(text.matchAll(regex));
}
