#!/usr/bin/env python3
"""Run only this directory's protocol models; preserve reproducible TLC evidence."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

HERE = Path(__file__).resolve().parent
DEFAULT_JAR = '/root/.cache/tla-reviews/Voucher-20261028-final-v3/tla2tools.jar'
INPUTS = ['TextSendOperations.tla', 'ReplacementCAS.tla', 'TextSendUI.tla',
          'cases.json', 'check.py', 'README.md']


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--jar', default=os.environ.get('TLA2TOOLS_JAR', DEFAULT_JAR))
    parser.add_argument('--jobs', type=int, default=3)
    parser.add_argument('--timeout', type=int, default=180)
    parser.add_argument('--case', action='append', help='select case; does not replace full RESULTS.md')
    args = parser.parse_args()
    jar = Path(args.jar).resolve()
    if not jar.is_file():
        parser.error(f'jar not found: {jar}')
    all_cases = json.loads((HERE / 'cases.json').read_text())
    if len({c['name'] for c in all_cases}) != len(all_cases):
        parser.error('duplicate case name')
    if args.case and set(args.case) - {c['name'] for c in all_cases}:
        parser.error('unknown --case')
    cases = [c for c in all_cases if not args.case or c['name'] in args.case]
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    output = HERE / 'evidence' / stamp
    snapshot = output / 'input'
    snapshot.mkdir(parents=True)
    hashes = {name: sha(HERE / name) for name in INPUTS}
    for name in INPUTS:
        shutil.copyfile(HERE / name, snapshot / name)
    jar_hash = sha(jar)
    print(f'Evidence: {output}', flush=True)

    def run(case):
        folder = output / case['name']
        folder.mkdir()
        module = case.get('module', 'TextSendOperations')
        shutil.copyfile(snapshot / f'{module}.tla', folder / f'{module}.tla')
        config = '\n'.join([
            f'SPECIFICATION {case.get("spec", "Spec")}', 'CHECK_DEADLOCK FALSE',
            f'CONSTANT Variant = "{case.get("variant", "fixed")}"',
            *([f'CONSTANT OperationCount = {case.get("operations", 1)}']
              if module == 'TextSendOperations' else []),
            *[f'INVARIANT {p}' for p in case.get('invariants', ['Safety'])],
            *[f'PROPERTY {p}' for p in case.get('properties', [])], ''])
        cfg = folder / f'{module}.cfg'
        cfg.write_text(config)
        java_tmp = folder / 'java-tmp'
        java_tmp.mkdir()
        command = ['java', f'-Djava.io.tmpdir={java_tmp}', '-XX:+UseParallelGC', '-Xmx512m',
                   '-cp', str(jar), 'tlc2.TLC', '-workers', '1', '-seed', '1', '-fp', '0',
                   '-metadir', str(folder / 'states'), '-config', cfg.name, f'{module}.tla']
        try:
            process = subprocess.run(command, cwd=folder, text=True, capture_output=True,
                                     timeout=args.timeout)
            code, log = process.returncode, process.stdout + process.stderr
        except subprocess.TimeoutExpired as error:
            code = -1
            def text(value):
                return value.decode(errors='replace') if isinstance(value, bytes) else (value or '')
            log = text(error.stdout) + text(error.stderr) + '\nHARNESS TIMEOUT\n'
        (folder / 'tlc.txt').write_text(log)
        expect = case['expect']
        trace_states = len(re.findall(r'^State \d+:', log, re.M))
        if expect == 'pass':
            matched = code == 0 and 'Model checking completed. No error has been found.' in log
        elif expect == 'temporal':
            matched = (code == 13 and 'Temporal properties were violated.' in log
                       and trace_states >= 1 and len(case.get('properties', [])) == 1)
        else:
            matched = code == 12 and f'Invariant {expect} is violated.' in log and trace_states >= 2
        counts = re.search(r'([\d,]+) states generated, ([\d,]+) distinct states found', log)
        depth = re.search(r'depth of the complete state graph search is (\d+)', log)
        version = re.search(r'^TLC2 Version (.+)$', log, re.M)
        result = {**case, 'matched': matched, 'exitCode': code,
                  'generated': counts.group(1) if counts else None,
                  'distinct': counts.group(2) if counts else None,
                  'depth': int(depth.group(1)) if depth else None,
                  'traceStates': trace_states, 'tlcVersion': version.group(1) if version else None,
                  'configSha256': sha(cfg), 'modelSha256': sha(folder / f'{module}.tla'),
                  'logSha256': sha(folder / 'tlc.txt'), 'command': command}
        print(f'{"OK" if matched else "FAIL"} {case["name"]}: exit={code}, '
              f'distinct={result["distinct"]}, trace={trace_states}', flush=True)
        shutil.rmtree(folder / 'states', ignore_errors=True)
        shutil.rmtree(java_tmp, ignore_errors=True)
        return result

    with ThreadPoolExecutor(max_workers=max(1, args.jobs)) as pool:
        futures = {pool.submit(run, c): c['name'] for c in cases}
        results_by_name = {futures[f]: f.result() for f in as_completed(futures)}
    results = [results_by_name[c['name']] for c in cases]
    unchanged = all(sha(HERE / name) == value for name, value in hashes.items()) and sha(jar) == jar_hash
    success = unchanged and all(r['matched'] for r in results)
    manifest = {'createdUTC': stamp, 'scope': 'protocol models only; no product changes/tests',
                'gitHead': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=HERE, text=True).strip(),
                'jar': str(jar), 'jarSha256': jar_hash, 'inputs': hashes,
                'inputsUnchanged': unchanged, 'fullSuite': not bool(args.case),
                'success': success, 'results': results}
    (output / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    report = ['# Text send operations — TLC results', '',
              f'**{"PASS: all cases matched expectations" if success else "FAILED / incomplete"}**. '
              'Independent bounded protocol models only; this is not product implementation verification.', '',
              f'Evidence: [{stamp}](evidence/{stamp}/manifest.json).', '',
              f'Baseline HEAD: `{manifest["gitHead"]}`.',
              f'Jar SHA-256: `{jar_hash}`.',
              'Each Java process: independent java.io.tmpdir, 512 MiB heap, one worker, seed=1, fp=0. '
              'Safety is exhaustive BFS; conditional recovery uses explicit weak fairness. '
              'Deadlock checking is disabled: quiescent finite workflows are permitted.', '',
              '| Case | Expected | Exit | Distinct | Trace states | Matched |',
              '| --- | --- | ---: | ---: | ---: | --- |']
    for r in results:
        report.append(f'| [{r["name"]}](evidence/{stamp}/{r["name"]}/tlc.txt) | '
                      f'{r["expect"]} | {r["exitCode"]} | {r["distinct"]} | {r["traceStates"]} | {r["matched"]} |')
    report += ['', 'Witnesses and legacy cases intentionally violate their named negated invariant. '
               'Every invariant counterexample must have at least two states; only the exact named '
               'invariant and exit 12 count. Temporal mutations require exit 13 and the sole property. '
               'Parse errors, timeouts, unrelated violations and empty traces never count as success.', '',
               'Bounds, protocol decisions, implementation handoff and limits are in [README.md](README.md). '
               'The complete two-ID cross-product has a smaller action set than the one-ID fault matrix; '
               'the CAS model permits two candidate requests but at most one committed child in the fixed protocol. '
               'Recovery liveness assumes stable original context, authentic readable sent results and fair GET/apply; '
               'unknown is allowed forever. No product files were used as model inputs.', '',
               '| Input | SHA-256 |', '| --- | --- |']
    report += [f'| `{name}` | `{value}` |' for name, value in hashes.items()]
    (output / 'RESULTS.md').write_text('\n'.join(report) + '\n')
    if not args.case:
        (HERE / 'RESULTS.md').write_text('\n'.join(report) + '\n')
    print(f'Inputs unchanged={unchanged}; success={success}', flush=True)
    raise SystemExit(0 if success else 1)


if __name__ == '__main__':
    main()
