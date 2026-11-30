import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

import { main } from "../../src/audit/cli";
import { RULES } from "../../src/audit/rules";
import { Scanner } from "../../src/audit/scan";
import { DIMENSIONS } from "../../src/audit/types";

const samplesDir = new URL("../../../../tests/", import.meta.url);
const slop = fileURLToPath(new URL("sample_slop.html", samplesDir));
const clean = fileURLToPath(new URL("sample_clean.html", samplesDir));
const temp = mkdtempSync(join(tmpdir(), "slop-audit-integration-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));

function runCli(args: string[]) {
  const stdoutWrite = process.stdout.write.bind(process.stdout);
  const stderrWrite = process.stderr.write.bind(process.stderr);
  let stdout = "";
  let stderr = "";
  process.stdout.write = ((chunk: string | Uint8Array) => {
    stdout += String(chunk);
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string | Uint8Array) => {
    stderr += String(chunk);
    return true;
  }) as typeof process.stderr.write;
  try {
    const code = main(args);
    return { code, stdout, stderr };
  } finally {
    process.stdout.write = stdoutWrite;
    process.stderr.write = stderrWrite;
  }
}

const scanner = new Scanner();
const declared = new Set([...RULES.map((rule) => rule.name), "emoji-as-icon"]);

describe("CLI integration", () => {
  it("triggers every declared rule on the sloppy sample", () => {
    const hits = new Set(scanner.scanFile(slop).map((finding) => finding.pattern));
    expect([...declared].filter((pattern) => !hits.has(pattern))).toEqual([]);
  });

  it("reports nothing on the clean sample", () => {
    expect(scanner.scanFile(clean)).toEqual([]);
  });

  it("marks a compliant example for every declared rule", () => {
    const source = readFileSync(clean, "utf8");
    const marked = new Set(Array.from(source.matchAll(/rule:\s*([\w-]+)/g), (match) => match[1]));
    expect([...declared].filter((pattern) => !marked.has(pattern))).toEqual([]);
    expect([...marked].filter((pattern) => !declared.has(pattern))).toEqual([]);
  });

  it("keeps JSON stdout pure and dimensions complete", () => {
    const csv = join(temp, "slop.json.csv");
    const result = runCli([slop, "--json", "--csv", csv]);
    expect(result.code).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.total_findings).toBeGreaterThan(0);
    expect(Object.keys(report.by_dimension).sort()).toEqual([...DIMENSIONS].sort());
    expect(existsSync(csv)).toBe(true);
  });

  it("emits zero findings for the clean page", () => {
    const result = runCli([clean, "--json", "--csv", join(temp, "clean.json.csv")]);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout).total_findings).toBe(0);
    expect(result.stderr).toContain("ZERO-FINDING COVERAGE");
  });

  it("gates on --fail-on without polluting stdout", () => {
    const dirty = runCli([slop, "--json", "--csv", join(temp, "gate-slop.csv"), "--fail-on", "high"]);
    expect(dirty.code).toBe(2);
    expect(dirty.stderr).toContain("FAIL");
    expect(JSON.parse(dirty.stdout)).toBeTypeOf("object");

    const cleanResult = runCli([clean, "--json", "--csv", join(temp, "gate-clean.csv"), "--fail-on", "high"]);
    expect(cleanResult.code).toBe(0);
    expect(cleanResult.stderr).toContain("PASS");
    expect(JSON.parse(cleanResult.stdout)).toBeTypeOf("object");
  });

  it("writes the fixed CSV columns with one row per finding", () => {
    const csv = join(temp, "rows.csv");
    const result = runCli([slop, "--json", "--csv", csv]);
    const report = JSON.parse(result.stdout);
    const rows = readFileSync(csv, "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
    expect(rows[0]).toBe("path,line,problem,fix");
    expect(rows.length - 1).toBe(report.total_findings);
    expect(rows.slice(1).every((row) => /,\d+,.+?,.+?$/.test(row))).toBe(true);
  });

  it("prints summary on the text path and keeps line numbers in range", () => {
    const result = runCli([slop, "--csv", join(temp, "text.csv")]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("SUMMARY");
    const totalLines = readFileSync(slop, "utf8").split(/\r?\n/).length;
    for (const finding of scanner.scanFile(slop)) {
      expect(finding.line).toBeGreaterThanOrEqual(1);
      expect(finding.line).toBeLessThanOrEqual(totalLines);
    }
  });

  it("returns exit 1 when nothing is scannable", () => {
    const result = runCli([join(temp, "empty"), "--csv", join(temp, "empty.csv")]);
    expect(result.code).toBe(1);
  });

  it("counts dimensions and severities exactly once per finding", () => {
    const report = JSON.parse(runCli([slop, "--json", "--csv", join(temp, "totals.csv")]).stdout);
    expect(Object.values(report.by_dimension).reduce((sum, value) => sum + Number(value), 0)).toBe(
      report.total_findings,
    );
    expect(Object.values(report.by_severity).reduce((sum, value) => sum + Number(value), 0)).toBe(
      report.total_findings,
    );
  });
});
