export const DIMENSIONS = [
  "1-Spacing",
  "2-Color",
  "3-Icons",
  "4-Copy",
  "5-Type",
  "6-Layout",
  "7-Details",
  "8-Visuals",
  "9-Motion",
] as const;

export type Dimension = (typeof DIMENSIONS)[number];

export const DIM_CN: Record<string, string> = {
  "1-Spacing": "间距",
  "2-Color": "颜色",
  "3-Icons": "图标",
  "4-Copy": "文案",
  "5-Type": "字体",
  "6-Layout": "布局",
  "7-Details": "细节",
  "8-Visuals": "视觉",
  "9-Motion": "动效",
};

export const SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];

export const SEVERITY_ICON: Record<Severity, string> = {
  critical: "[!]",
  high: "[!]",
  medium: "[~]",
  low: "[-]",
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "CRITICAL (一眼AI)",
  high: "HIGH     (明显AI痕迹)",
  medium: "MEDIUM   (需要留意)",
  low: "LOW      (轻微问题)",
};

export interface Finding {
  file: string;
  line: number;
  dimension: string;
  severity: string;
  pattern: string;
  message: string;
  suggestion: string;
  context: string;
}

// 键名沿用 Python dataclass.asdict 的 snake_case，保证 --json 下游兼容。
export interface AuditReport {
  scanned_files: number;
  total_findings: number;
  by_dimension: Record<string, number>;
  by_severity: Record<string, number>;
  findings: Finding[];
}

export interface ScanView {
  text: string;
  source: string;
  offsets: number[];
  lineStarts: number[];
}

export type Guard = (text: string, match: RegExpExecArray) => boolean;

export interface MatcherLike {
  find(view: ScanView | string): Array<[number, number]>;
}

export interface Rule {
  name: string;
  matchers: MatcherLike[];
  dimension: string;
  severity: string;
  message: string;
  suggestion: string;
}

export const SUPPORTED_EXTS = new Set([
  ".html",
  ".htm",
  ".css",
  ".scss",
  ".less",
  ".jsx",
  ".tsx",
  ".js",
  ".ts",
  ".vue",
  ".svelte",
]);

export const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  "__pycache__",
  "vendor",
  ".cache",
  "venv",
  "reference",
]);

export const DEFAULT_CSV = "ai_ui_audit_report.csv";

// 包含 U+2B00-2BFF（⭐ 等）与变体选择符；选择符单独分支，避免字符类内的组合字符警告。
export const EMOJI_RE =
  /(?:\uFE0F|[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u2300-\u23FF\u2B00-\u2BFF\u{1F900}-\u{1F9FF}])/gu;
