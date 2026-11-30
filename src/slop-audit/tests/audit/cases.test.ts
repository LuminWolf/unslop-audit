import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { RULES } from "../../src/audit/rules";
import { Scanner } from "../../src/audit/scan";
import { DIMENSIONS } from "../../src/audit/types";
import cases from "./cases.json";

const temp = mkdtempSync(join(tmpdir(), "slop-audit-cases-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));

const scanner = new Scanner();
const results = new Map<string, Set<string>>();
for (const testCase of cases) {
  const path = join(temp, `${testCase.id}.${testCase.ext}`);
  writeFileSync(path, testCase.source, "utf8");
  results.set(testCase.id, new Set(scanner.scanFile(path).map((finding) => finding.pattern)));
}

describe("ported HTML/CSS fragment cases", () => {
  it.each(cases)("$id $kind", (testCase) => {
    const hits = results.get(testCase.id) ?? new Set<string>();
    if (testCase.kind === "allowed" || testCase.kind === "overreach") {
      expect([...hits]).toEqual([]);
    } else if (testCase.kind === "gap") {
      expect(hits.size).toBeGreaterThan(0);
    } else {
      expect(testCase.expect.filter((pattern) => !hits.has(pattern))).toEqual([]);
    }
  });

  it("leaves no dead rules", () => {
    const covered = new Set<string>();
    for (const hits of results.values()) for (const pattern of hits) covered.add(pattern);
    const declared = new Set([...RULES.map((item) => item.name), "emoji-as-icon"]);
    expect([...declared].filter((pattern) => !covered.has(pattern))).toEqual([]);
  });

  it("keeps the skill dimension order", () => {
    expect(DIMENSIONS.map((dimension) => dimension.slice(dimension.indexOf("-") + 1))).toEqual([
      "Spacing", "Color", "Icons", "Copy", "Type", "Layout", "Details", "Visuals", "Motion",
    ]);
  });
});
