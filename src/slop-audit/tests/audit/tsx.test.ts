import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

import { Scanner } from "../../src/audit/scan";

const fixturesDir = new URL("../../../../tests/unittests/", import.meta.url);
const temp = mkdtempSync(join(tmpdir(), "slop-audit-tsx-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));

const scanner = new Scanner();
const fixtures = readdirSync(fixturesDir)
  .filter((name) => existsSync(new URL(`${name}/case.tsx`, fixturesDir)))
  .sort();
const findingsByFixture = new Map(
  fixtures.map((name) => [
    name,
    scanner.scanFile(fileURLToPath(new URL(`${name}/case.tsx`, fixturesDir))),
  ]),
);

const NEGATIVE = [
  ["N01", "// padding: 13px\nexport const C = () => <div />;", ["css-spacing-off-grid"]],
  ["N02", "/* supercharge */\nexport const C = () => <div />;", ["marketing-words"]],
  ["N03", "// ✨\nexport const C = () => <div />;", ["emoji-as-icon"]],
  [
    "N04",
    'const msg = "Supercharge your workflow";\nexport const C = () => <div />;',
    ["marketing-words"],
  ],
  ["N05", "export const C = (props) => <div className={props.className} />;", []],
] as const;

const negativeFindings = NEGATIVE.map(([id, source]) => {
  const path = join(temp, `${id}.tsx`);
  writeFileSync(path, source, "utf8");
  return scanner.scanFile(path);
});

describe("TSX tree-sitter view", () => {
  it("covers all 17 fixtures", () => {
    expect(fixtures).toHaveLength(17);
  });

  it.each(fixtures)("%s hits its rule", (name) => {
    const patterns = new Set((findingsByFixture.get(name) ?? []).map((item) => item.pattern));
    expect(patterns.has(name)).toBe(true);
  });

  it.each(fixtures)("%s reports each rule once", (name) => {
    const count = (findingsByFixture.get(name) ?? []).filter((item) => item.pattern === name).length;
    expect(count).toBe(1);
  });

  it("does not report commented-out padding", () => {
    const lines = (findingsByFixture.get("css-spacing-off-grid") ?? [])
      .filter((item) => item.pattern === "css-spacing-off-grid")
      .map((item) => item.line);
    expect(lines).toEqual([3]);
  });

  it.each(fixtures)("%s stays within source line range", (name) => {
    const total = readFileSync(new URL(`${name}/case.tsx`, fixturesDir), "utf8")
      .split(/\r?\n/).length;
    for (const finding of findingsByFixture.get(name) ?? []) {
      expect(finding.line).toBeGreaterThanOrEqual(1);
      expect(finding.line).toBeLessThanOrEqual(total);
    }
  });

  it.each(NEGATIVE.map(([id, , forbidden]) => ({ id, forbidden })))(
    "$id does not report forbidden rules",
    ({ id, forbidden }) => {
      const hits = new Set(
        negativeFindings[NEGATIVE.findIndex((item) => item[0] === id)].map((item) => item.pattern),
      );
      expect(forbidden.filter((pattern) => hits.has(pattern))).toEqual([]);
    },
  );

  it("returns no findings for unknown dynamic className", () => {
    expect(negativeFindings[4]).toEqual([]);
  });
});
