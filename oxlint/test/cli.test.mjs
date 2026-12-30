import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { recommended } from "../index.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const bin = fileURLToPath(new URL("bin/oxlint", import.meta.resolve("oxlint/package.json")));
const fixtures = "tests/unittests";

function lint(status, config, ...args) {
  const result = spawnSync(process.execPath, [bin, "-c", config, "--format", "json", ...args], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, status, result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

test("推荐配置在仓库的每个 TSX 样例中命中对应规则", () => {
  const cases = readdirSync(join(root, fixtures))
    .filter(id => existsSync(join(root, fixtures, id, "case.tsx")));
  assert.ok(cases.length > 0);
  const result = lint(1, "oxlint/recommended.mjs", ...cases.map(id => `${fixtures}/${id}/case.tsx`));
  assert.equal(result.number_of_files, cases.length);
  assert.equal(result.number_of_rules, Object.keys(recommended).length);
  for (const id of cases) {
    const hits = result.diagnostics.filter(d =>
      basename(dirname(d.filename)) === id && d.code === `unslop(${id})`);
    assert.equal(hits.length, 1, id);
    const [hit] = hits;
    assert.equal(hit.severity, recommended[`unslop/${id}`] === "warn" ? "warning" : "error");
    if (id === "css-spacing-off-grid") assert.equal(hit.labels[0].span.line, 3);
  }
});

test("JSON 配置可单独启用规则，退出码遵循 Oxlint 的 --deny-warnings", () => {
  const args = ["oxlint/test/one-rule.json", `${fixtures}/greeting/case.tsx`];
  const { diagnostics } = lint(0, ...args);
  assert.deepEqual(diagnostics.map(d => [d.code, d.severity]), [["unslop(multi-bang)", "warning"]]);
  assert.deepEqual(lint(1, ...args, "--deny-warnings").diagnostics, diagnostics);
});
