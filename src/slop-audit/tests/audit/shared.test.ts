import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

import { Scanner } from "../../src/audit/scan";

const casesDir = new URL("../../../../tests/shared/cases/", import.meta.url);
const temp = mkdtempSync(join(tmpdir(), "slop-audit-shared-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));

const SURFACES = new Set(["html", "css"]);
const scanner = new Scanner();
const cases = readdirSync(casesDir)
  .filter((name) => name.endsWith(".json"))
  .flatMap((name) => {
    const fixture = JSON.parse(readFileSync(fileURLToPath(new URL(name, casesDir)), "utf8"));
    return fixture.cases
      .filter((testCase: { surface: string }) => SURFACES.has(testCase.surface))
      .map((testCase: { name: string; surface: string; source: string; expect: Array<{ rule: string; line: number }>; filename?: string }) => ({
        fixture: name,
        rule: fixture.rule,
        ...testCase,
      }));
  });

describe("shared HTML/CSS cases", () => {
  it("loads shared fixtures", () => {
    expect(cases.length).toBeGreaterThan(0);
  });

  it.each(cases)("$fixture / $name", (testCase) => {
    const path = join(temp, testCase.filename || `case.${testCase.surface}`);
    writeFileSync(path, testCase.source, "utf8");
    const hits = scanner.scanFile(path).filter((finding) => finding.pattern === testCase.rule);
    const expected = testCase.expect.filter(
      (item) => item.rule === testCase.rule || item.rule === `slop-audit/${testCase.rule}`,
    );
    expect(hits).toHaveLength(expected.length);
    expect(hits.map((finding) => finding.line).sort((left, right) => left - right)).toEqual(
      expected.map((item) => item.line).sort((left, right) => left - right),
    );
  });
});
