"""Python-as-plan 命令行入口：参数解析与退出码。

文件访问与计划解析在 plan_source.py，核心逻辑在 plan_core.py。
stdout 只输出结果，stderr 只写 WARNING / ERROR。
"""

from __future__ import annotations

import argparse
import sys

from plan_core import render_plan, verify_plan
from plan_source import InputError, emit, parse_plan, read_source
from policy import CedarEvaluator


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="plan_cli.py", add_help=True)
    subparsers = parser.add_subparsers(dest="mode", required=True)

    verify_parser = subparsers.add_parser("verify", help="核验 JSON 计划")
    verify_parser.add_argument("--plan", required=True)
    verify_parser.add_argument("--out")

    args = parser.parse_args(argv)
    source = read_source(args.plan)
    plan = parse_plan(source, args.plan)
    report = verify_plan(plan, args.plan, evaluator=CedarEvaluator())

    if report["verdict"] == "block":
        sys.stderr.write(f"WARNING: 发现 {len(report['blockers'])} 条阻断项，计划被打回重写\n")
        return 1

    emit(render_plan(plan), args.out)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except InputError as error:
        sys.stderr.write(f"ERROR: {error}\n")
        sys.exit(2)
