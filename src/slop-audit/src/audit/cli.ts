#!/usr/bin/env node
import { pathToFileURL } from "node:url";

import { buildReport, printReport, printSummary, stderrWriter, stdoutWriter, writeCsv } from "./report.js";
import { collectFiles, Scanner } from "./scan.js";
import { DEFAULT_CSV, SEVERITIES, SUPPORTED_EXTS, type Severity } from "./types.js";

export interface CliArgs {
  target: string;
  json: boolean;
  csv: string;
  fixHints: boolean;
  failOn?: Severity;
}

const USAGE =
  "usage: audit [-h] [--json] [--csv [PATH]] [--fix-hints] " +
  "[--fail-on {critical,high,medium,low}] target";

export function buildArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    target: "",
    json: false,
    csv: DEFAULT_CSV,
    fixHints: false,
  };
  const positional: string[] = [];
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index];
    if (token === "--json") {
      args.json = true;
    } else if (token === "--fix-hints") {
      args.fixHints = true;
    } else if (token === "--csv" || token.startsWith("--csv=")) {
      const inline = token.startsWith("--csv=") ? token.slice("--csv=".length) : undefined;
      const next = argv[index + 1];
      args.csv = inline ?? (next && !next.startsWith("-") ? (index++, next) : DEFAULT_CSV);
    } else if (token === "--fail-on" || token.startsWith("--fail-on=")) {
      const value = token.startsWith("--fail-on=")
        ? token.slice("--fail-on=".length)
        : argv[++index];
      if (!value || !SEVERITIES.includes(value as Severity)) {
        throw new Error(`invalid --fail-on: ${String(value)}; ${USAGE}`);
      }
      args.failOn = value as Severity;
    } else if (token === "-h" || token === "--help") {
      throw new Error(USAGE);
    } else if (token.startsWith("-")) {
      throw new Error(`unrecognized arguments: ${token}; ${USAGE}`);
    } else {
      positional.push(token);
    }
  }
  if (!positional.length) throw new Error(`the following arguments are required: target; ${USAGE}`);
  args.target = positional[0];
  return args;
}

export function main(argv: string[] = process.argv.slice(2)): number {
  let args: CliArgs;
  try {
    args = buildArgs(argv);
  } catch (error) {
    stderrWriter(String(error instanceof Error ? error.message : error));
    return 2;
  }

  const files = collectFiles(args.target);
  if (!files.length) {
    stderrWriter(
      "No scannable files found. Supported: " + Array.from(SUPPORTED_EXTS).sort().join(", "),
    );
    return 1;
  }

  const scanner = new Scanner();
  const findings = files.flatMap((file) => scanner.scanFile(file));
  const report = buildReport(files, findings);
  writeCsv(findings, args.csv);

  if (args.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    printSummary(report, findings, stderrWriter, args.csv, files);
  } else {
    printReport(report, findings, false, stdoutWriter, args.csv);
  }

  if (args.failOn) {
    const blockingIndex = SEVERITIES.indexOf(args.failOn);
    const blocking = findings.filter(
      (finding) => SEVERITIES.indexOf(finding.severity as Severity) >= blockingIndex,
    );
    if (blocking.length) {
      stderrWriter(`FAIL: ${blocking.length} issues >= ${args.failOn}`);
      return 2;
    }
    stderrWriter(`PASS: no issues >= ${args.failOn}`);
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
