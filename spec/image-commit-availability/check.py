#!/usr/bin/env python3
"""Run actual bounded TLC checks; retain and strictly validate all evidence."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent
SAFETY = ["TypeOK", "SentRequiresAck", "UnknownAfter500", "SingleSDKInvocation",
          "NoAutomaticRetry", "AckIsDurable", "CommitDiagnostic"]
CASES = [
    ("safety", "fixed", SAFETY, [], None),
    ("liveness", "fixed", SAFETY, ["ConditionalLoad", "GETPreservesSend", "ReloadPreservesSend"], None),
    ("witness-real-failure", "fixed", ["NoRealFailure"], [], "NoRealFailure"),
    ("witness-reload-recovery", "fixed", ["NoReloadRecovery"], [], "NoReloadRecovery"),
    ("witness-live-premise", "fixed", ["NoLivePremise"], [], "NoLivePremise"),
    ("witness-ack-then-404", "fixed", ["NoAck404"], [], "NoAck404"),
    ("bad-echo-sent", "echo-sent", ["SentRequiresAck"], [], "SentRequiresAck"),
    ("bad-resource-sent", "resource-sent", ["SentRequiresAck"], [], "SentRequiresAck"),
    ("bad-reload-resend", "reload-resend", ["SingleSDKInvocation"], [], "SingleSDKInvocation"),
    ("bad-500-retry", "500-retry", ["NoAutomaticRetry"], [], "NoAutomaticRetry"),
    ("bad-404-revoke", "404-revoke", ["AckIsDurable"], [], "AckIsDurable"),
]


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--jar", type=Path)
    args = parser.parse_args()
    jars = [args.jar] if args.jar else [Path(base) / "tla-reviews/Voucher-20261028-final-v3/tla2tools.jar"
                                       for base in ["/root/.cache", "/root/dev/.cache"]]
    jar = next((p.resolve() for p in jars if p and p.is_file()), None)
    if jar is None:
        raise SystemExit("TLC jar not found")
    evidence = ROOT / "evidence" / datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    evidence.mkdir(parents=True)
    inputs = evidence / "input"
    inputs.mkdir()
    for name in ["ImageCommit.tla", "INPUT.md", "README.md", "check.py"]:
        shutil.copy2(ROOT / name, inputs / name)
    configs = ROOT / "configs"
    configs.mkdir(exist_ok=True)
    results = []
    for name, variant, invariants, properties, violation in CASES:
        run = evidence / name
        run.mkdir()
        shutil.copy2(inputs / "ImageCommit.tla", run / "ImageCommit.tla")
        cfg = f'SPECIFICATION Spec\nCONSTANT Variant = "{variant}"\nCHECK_DEADLOCK FALSE\n'
        cfg += "".join(f"INVARIANT {p}\n" for p in invariants)
        cfg += "".join(f"PROPERTY {p}\n" for p in properties)
        (configs / f"{name}.cfg").write_text(cfg)
        (run / "ImageCommit.cfg").write_text(cfg)
        expected = 12 if violation else 0
        with tempfile.TemporaryDirectory(prefix="java-", dir=run) as tmp:
            command = ["java", f"-Djava.io.tmpdir={tmp}", "-XX:+UseParallelGC", "-Xmx512m",
                       "-cp", str(jar), "tlc2.TLC", "-workers", "1", "-seed", "1",
                       "-metadir", str(Path(tmp) / "states"), "-config", "ImageCommit.cfg", "ImageCommit.tla"]
            try:
                proc = subprocess.run(command, cwd=run, stdout=subprocess.PIPE,
                                      stderr=subprocess.STDOUT, timeout=90, env={**os.environ, "LC_ALL": "C"})
                output = proc.stdout.decode("utf-8", errors="replace")
                code = proc.returncode
            except subprocess.TimeoutExpired as exc:
                output = (exc.stdout or b"").decode("utf-8", errors="replace") + "\nCHECKER TIMEOUT\n"
                code = 124
        (run / "tlc.log").write_text(output)
        traces = re.findall(r"^State (\d+):", output, re.M)
        found = re.findall(r"^Error: Invariant (\w+) is violated\.", output, re.M)
        finished = "Finished in " in output
        explored = re.search(r"(\d+) states generated, (\d+) distinct states found", output)
        ok = code == expected and finished and explored is not None
        if violation:
            ok = ok and found == [violation] and len(traces) >= 2
            ok = ok and list(map(int, traces)) == list(range(1, len(traces) + 1))
            ok = ok and "The behavior up to this point is:" in output
            ok = ok and len(re.findall(r"^Error:", output, re.M)) == 2
            # Check concrete state contents too, not just TLC's violation heading.
            blocks = re.split(r"^State \d+:.*$", output, flags=re.M)[1:]
            states = [dict(re.findall(r'^/\\ (\w+) = (.+)$', block, re.M)) for block in blocks]
            end = states[-1] if states else {}
            required = {
                "witness-real-failure": {"outcome": '"500"', "echo": "TRUE", "ack": "FALSE", "send": '"unknown"', "available": "{}", "lastGet": "{}", "gets": "1", "reloads": "0", "sdkCalls": "1"},
                "witness-reload-recovery": {"outcome": '"500"', "echo": "TRUE", "ack": "FALSE", "send": '"unknown"', "gets": "3", "reloads": "2", "sdkCalls": "1", "recovered": "TRUE", "reload404": "TRUE"},
                "witness-live-premise": {"pending": "TRUE", "reload404": "TRUE", "reloads": "2", "outcome": '"500"', "ack": "FALSE"},
                "witness-ack-then-404": {"ack": "TRUE", "send": '"sent"', "ackThen404": "TRUE"},
                "bad-echo-sent": {"echo": "TRUE", "send": '"sent"', "ack": "FALSE"},
                "bad-resource-sent": {"send": '"sent"', "ack": "FALSE"},
                "bad-reload-resend": {"reloads": "1", "sdkCalls": "2"},
                "bad-500-retry": {"outcome": '"500"', "autoRetries": "1", "sdkCalls": "2"},
                "bad-404-revoke": {"ack": "TRUE", "send": '"unknown"'},
            }[name]
            ok = ok and all(end.get(k) == v for k, v in required.items())
            if name == "witness-reload-recovery":
                ok = ok and any(s.get("reload404") == "TRUE" and s.get("lastGet") == "{}" for s in states)
            if name == "witness-ack-then-404":
                ok = ok and any(s.get("ack") == "TRUE" and "source" in s.get("lastGet", "")
                                and "thumbnail" in s.get("lastGet", "") for s in states)
        else:
            ok = ok and "Model checking completed. No error has been found." in output
            ok = ok and "Error:" not in output and not traces
            if properties:
                ok = ok and "Checking temporal properties" in output
        result = dict(case=name, variant=variant, invariants=invariants, properties=properties,
                      expected_exit=expected, actual_exit=code, expected_violation=violation,
                      actual_violations=found, trace_states=len(traces), passed=bool(ok),
                      generated=int(explored[1]) if explored else None,
                      distinct=int(explored[2]) if explored else None, command=command)
        (run / "result.json").write_text(json.dumps(result, indent=2) + "\n")
        results.append(result)
        print(f"{name}: {'PASS' if ok else 'FAIL'} exit={code}/{expected} trace={len(traces)}", flush=True)
    (evidence / "summary.json").write_text(json.dumps(results, indent=2) + "\n")
    passed = all(r["passed"] for r in results)
    report = "# TLC 实跑结果\n\n" + ("全部严格核验通过。" if passed else "存在核验失败，查看日志。")
    report += " 预期 witness/变体反例退出码为 12，正向检查为 0。\n\n"
    report += "| 检查 | 退出码（实际/预期） | 指定违反性质 | trace 状态 | distinct | 核验 |\n|---|---|---|---:|---:|---|\n"
    for r in results:
        report += f'| {r["case"]} | {r["actual_exit"]}/{r["expected_exit"]} | {r["expected_violation"] or "无"} | {r["trace_states"]} | {r["distinct"]} | {"PASS" if r["passed"] else "FAIL"} |\n'
    report += f"\n本次证据目录：`{evidence.relative_to(ROOT)}`。\n"
    report += "正向检查的完整性质见 configs 与本次 summary.json；每项保留完整 tlc.log 和 result.json。\n"
    report += "加载活性只在稳定资源与待处理用户 reload 条件下成立；witness-live-premise 与\nwitness-reload-recovery 提供非空前提及完成路径。Ack 后404也有独立可达 witness。\n"
    report += "\n独立抽象模型不读取 TS，不是实现一致性证明，也不声称修复 Steam 500。\n"
    report += "\n早期模型运行保留在 attempts/：首轮布尔赋值缺少括号被严格拒绝；随后修正通过。\n最终轮进一步要求 Ack 后先 GET 200、再 GET 404 的 witness，并核验具体 trace 字段。\n"
    (ROOT / "RESULTS.md").write_text(report)
    shutil.copy2(ROOT / "RESULTS.md", evidence / "RESULTS.md")
    manifest = {str(p.relative_to(ROOT)): digest(p) for p in sorted(ROOT.rglob("*"))
                if p.is_file() and p.name != "manifest.json"}
    manifest["external:tlc-jar:" + str(jar)] = digest(jar)
    (evidence / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    if not passed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
