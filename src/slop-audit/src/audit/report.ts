import { writeFileSync } from "node:fs";
import { extname } from "node:path";

import { RULES } from "./rules.js";
import {
  DIMENSIONS,
  DIM_CN,
  SEVERITIES,
  SEVERITY_ICON,
  SEVERITY_LABEL,
  type AuditReport,
  type Finding,
} from "./types.js";

type Writer = (line: string) => void;

export const stdoutWriter: Writer = (line) => process.stdout.write(`${line}\n`);
export const stderrWriter: Writer = (line) => process.stderr.write(`${line}\n`);

const SEVERITY_ORDER: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

function orderedFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (left, right) =>
      (left.file < right.file ? -1 : left.file > right.file ? 1 : 0) ||
      left.line - right.line ||
      (SEVERITY_ORDER[left.severity] ?? 9) - (SEVERITY_ORDER[right.severity] ?? 9),
  );
}

export function buildReport(files: string[], findings: Finding[]): AuditReport {
  const report: AuditReport = {
    scanned_files: files.length,
    total_findings: findings.length,
    by_dimension: {},
    by_severity: {},
    findings: findings.map((finding) => ({ ...finding })),
  };
  for (const dimension of DIMENSIONS) {
    const count = findings.filter((finding) => finding.dimension === dimension).length;
    if (count) report.by_dimension[dimension] = count;
  }
  for (const severity of SEVERITIES) {
    const count = findings.filter((finding) => finding.severity === severity).length;
    if (count) report.by_severity[severity] = count;
  }
  return report;
}

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function writeCsv(findings: Finding[], path: string): void {
  const rows = ["path,line,problem,fix"];
  for (const finding of orderedFindings(findings)) {
    rows.push(
      [
        csvCell(finding.file),
        csvCell(finding.line),
        csvCell(finding.message),
        csvCell(finding.suggestion),
      ].join(","),
    );
  }
  writeFileSync(path, `\uFEFF${rows.join("\r\n")}\r\n`, "utf8");
}

export function printFindings(
  findings: Finding[],
  showFixHints = false,
  write: Writer = stdoutWriter,
): void {
  for (const finding of orderedFindings(findings)) {
    let line = `${finding.file}:${finding.line}: ${finding.message}`;
    if (showFixHints && finding.suggestion) line += `  [fix: ${finding.suggestion}]`;
    write(line);
  }
}

export function printSummary(
  report: AuditReport,
  findings: Finding[],
  write: Writer = stdoutWriter,
  csvPath?: string,
  files: string[] = [],
): void {
  const sep = "=".repeat(72);
  const thin = "-".repeat(72);

  write("\n" + sep);
  write("  SUMMARY");
  write(sep);
  write(`  Scanned files : ${report.scanned_files}`);
  write(`  Total issues  : ${report.total_findings}`);
  if (csvPath) write(`  CSV file      : ${csvPath}`);

  write("\n  BY DIMENSION");
  write(`  ${"Dimension".padEnd(22)} ${"CRIT".padStart(5)} ${"HIGH".padStart(5)} ${"MED".padStart(5)} ${"LOW".padStart(5)} ${"Total".padStart(6)}`);
  write("  " + thin.slice(0, 52));
  for (const dimension of DIMENSIONS) {
    const items = findings.filter((finding) => finding.dimension === dimension);
    if (!items.length) continue;
    const counts = SEVERITIES.map(
      (severity) => items.filter((finding) => finding.severity === severity).length,
    );
    const label = `${dimension} (${DIM_CN[dimension] ?? ""})`;
    write(
      `  ${label.padEnd(22)} ${String(counts[0]).padStart(5)} ${String(counts[1]).padStart(5)} ` +
        `${String(counts[2]).padStart(5)} ${String(counts[3]).padStart(5)} ${String(items.length).padStart(6)}`,
    );
  }

  write("\n  BY SEVERITY");
  for (const severity of SEVERITIES) {
    const count = report.by_severity[severity] ?? 0;
    if (count) {
      write(`  ${SEVERITY_ICON[severity]} ${SEVERITY_LABEL[severity]}  ${count} found`);
    }
  }

  const affectedFiles = new Set(findings.map((finding) => finding.file));
  write("\n" + sep);
  write(`  Total: ${report.total_findings} issues across ${affectedFiles.size} files`);
  write(sep + "\n");

  if (report.total_findings === 0) {
    write("  ZERO-FINDING COVERAGE (not equivalent to 'clean')");
    write("  " + thin);
    write(`  Rules loaded : src/slop-audit/src/audit/rules.ts (${RULES.length} rules)`);
    const extensions = new Map<string, number>();
    for (const path of files) {
      const suffix = extname(path).toLowerCase();
      extensions.set(suffix, (extensions.get(suffix) ?? 0) + 1);
    }
    const detail = extensions.size
      ? Array.from(extensions.entries())
          .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
          .map(([extension, count]) => `${extension}=${count}`)
          .join(", ")
      : "none";
    write(`  Scanned types: ${detail}`);
    if (![".css", ".scss", ".less"].some((extension) => extensions.has(extension))) {
      write("  NOT EXERCISED: CSS property rules (no .css/.scss/.less in scope)");
    }
    write("  NOTE: Chinese copy rules loaded; verify scanned text contains Chinese");
    write("  " + thin + "\n");
  }
}

export function printReport(
  report: AuditReport,
  findings: Finding[],
  showFixHints = false,
  write: Writer = stdoutWriter,
  csvPath?: string,
): void {
  printFindings(findings, showFixHints, write);
  printSummary(report, findings, write, csvPath);
}
