import { maskComments } from "./matching.js";
import type { ScanView } from "./types.js";

export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let index = 0; index < text.length; index++) {
    if (text[index] === "\n") starts.push(index + 1);
  }
  return starts;
}

/** bisect_right：返回 <= offset 的行首数量，即 1-based 行号。 */
export function lineOf(starts: number[], offset: number): number {
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (starts[middle] <= offset) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function makeTextView(text: string): ScanView {
  const masked = maskComments(text);
  return {
    text: masked,
    source: text,
    offsets: Array.from({ length: masked.length }, (_, index) => index),
    lineStarts: lineStarts(text),
  };
}

/** 扫描文本区间 -> 源文件字符偏移区间，与 Python Scanner.source_span 一致。 */
export function sourceSpan(
  view: ScanView,
  start: number,
  end?: number,
): [number, number] {
  const size = view.offsets.length;
  if (size === 0) return [0, 0];
  const sourceStart =
    start < size ? view.offsets[start] : view.source.length;
  if (end === undefined || end <= start) return [sourceStart, sourceStart + 1];
  const sourceEnd = view.offsets[Math.min(end - 1, size - 1)] + 1;
  return [sourceStart, Math.max(sourceStart, sourceEnd)];
}

/** 探针确认：Node 绑定的节点偏移就是 JS 字符串 UTF-16 索引，无需字节换算。 */
export interface SourceIndex {
  source: string;
}

export function indexSource(text: string): SourceIndex {
  return { source: text };
}

export function byteStartOf(node: any): number {
  return node.startIndex;
}

export function charRangeOf(node: any, _index: SourceIndex): [number, number] {
  return [node.startIndex, node.endIndex];
}

export function nodeText(node: any, index: SourceIndex): string {
  const [start, end] = charRangeOf(node, index);
  return index.source.slice(start, end);
}

export function nodeCharStart(node: any, index: SourceIndex): number {
  return charRangeOf(node, index)[0];
}
