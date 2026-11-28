#!/usr/bin/env python3
"""Run independent TLC safety, post-durable liveness, witnesses and mutations.

All generated configs, logs, state directories and results stay under this folder.
Expected failures must name the exact invariant/property and TLC exit code.
"""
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


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--jar', default=os.environ.get('TLA2TOOLS_JAR', DEFAULT_JAR))
    parser.add_argument('--timeout', type=int, default=90)
    parser.add_argument('--jobs', type=int, default=3)
    parser.add_argument('--case', action='append', help='run only these case names')
    args = parser.parse_args()
    jar = Path(args.jar).resolve()
    if not jar.is_file():
        parser.error(f'jar not found: {jar}')
    cases = json.loads((HERE / 'cases.json').read_text())
    if args.case:
        requested = set(args.case)
        known = {case['name'] for case in cases}
        if requested - known:
            parser.error(f'unknown cases: {sorted(requested - known)}')
        cases = [case for case in cases if case['name'] in requested]
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    output = HERE / 'evidence' / stamp
    output.mkdir(parents=True)
    inputs = ['SendReceipts.tla', 'Safety.cfg', 'Recovery.cfg', 'cases.json', 'check.py', 'README.md']
    hashes = {name: sha(HERE / name) for name in inputs}
    (output / 'input').mkdir()
    for name in inputs:
        shutil.copyfile(HERE / name, output / 'input' / name)
    print(f'Evidence: {output}', flush=True)

    def run(case):
        folder = output / case['name']
        folder.mkdir()
        shutil.copyfile(output / 'input' / 'SendReceipts.tla', folder / 'SendReceipts.tla')
        config = '\n'.join([
            f'SPECIFICATION {case.get("spec", "Spec")}', 'CHECK_DEADLOCK FALSE',
            f'CONSTANT Variant = "{case.get("variant", "fixed")}"',
            *[f'INVARIANT {x}' for x in case.get('invariants', ['Safety'])],
            *[f'PROPERTY {x}' for x in case.get('properties', [])], ''])
        if 'config' in case:
            config = (output / 'input' / case['config']).read_text()
        (folder / 'SendReceipts.cfg').write_text(config)
        java_tmp = folder / 'java-tmp'
        java_tmp.mkdir()
        command = ['java', f'-Djava.io.tmpdir={java_tmp}', '-XX:+UseParallelGC', '-Xmx512m', '-cp', str(jar),
                   'tlc2.TLC', '-workers', '1', '-seed', '1', '-fp', '0',
                   '-metadir', str(folder / 'states'), '-config', 'SendReceipts.cfg',
                   'SendReceipts.tla']
        try:
            process = subprocess.run(command, cwd=folder, text=True, capture_output=True,
                                     timeout=args.timeout)
            code, log = process.returncode, process.stdout + process.stderr
        except subprocess.TimeoutExpired as error:
            code = -1
            log = (error.stdout or b'').decode() + (error.stderr or b'').decode()
        (folder / 'tlc.txt').write_text(log)
        expect = case['expect']
        if expect == 'pass':
            matched = code == 0 and 'Model checking completed. No error has been found.' in log
        elif expect == 'temporal':
            matched = code == 13 and 'Temporal properties were violated.' in log
        else:
            matched = code == 12 and f'Invariant {expect} is violated.' in log
        counts = re.search(r'([\d,]+) states generated, ([\d,]+) distinct states found', log)
        depth = re.search(r'depth of the complete state graph search is (\d+)', log)
        version = re.search(r'^TLC2 Version (.+)$', log, re.M)
        result = {**case, 'matched': matched, 'exitCode': code,
                  'generated': counts.group(1) if counts else None,
                  'distinct': counts.group(2) if counts else None,
                  'depth': int(depth.group(1)) if depth else None,
                  'traceStates': len(re.findall(r'^State \d+:', log, re.M)),
                  'tlcVersion': version.group(1) if version else None,
                  'configSha256': sha(folder / 'SendReceipts.cfg'),
                  'modelSha256': sha(folder / 'SendReceipts.tla'),
                  'logSha256': sha(folder / 'tlc.txt'), 'command': command}
        print(f'{"OK" if matched else "FAIL"} {case["name"]}: '
              f'exit={code}, distinct={result["distinct"]}, trace={result["traceStates"]}', flush=True)
        # TLC metadir is scratch; complete logs, config and input copies are evidence.
        shutil.rmtree(folder / 'states', ignore_errors=True)
        shutil.rmtree(java_tmp, ignore_errors=True)
        return result

    with ThreadPoolExecutor(max_workers=max(1, args.jobs)) as pool:
        futures = {pool.submit(run, case): case['name'] for case in cases}
        by_name = {futures[f]: f.result() for f in as_completed(futures)}
    results = [by_name[case['name']] for case in cases]
    unchanged = all(sha(HERE / name) == digest for name, digest in hashes.items())
    success = unchanged and all(row['matched'] for row in results)
    manifest = {'createdUTC': stamp, 'scope': 'independent model only; no product tests',
                'gitHead': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=HERE, text=True).strip(),
                'jar': str(jar), 'jarSha256': sha(jar), 'inputs': hashes,
                'inputsUnchanged': unchanged, 'success': success, 'results': results}
    (output / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    report = [
        '# Send receipts — TLC results', '',
        f'Overall: **{"all cases matched expectations" if success else "FAILED / incomplete"}**. '
        'This checks the independent protocol model; implementation tests and source mapping are described separately in README.md.', '',
        f'Evidence: [{stamp}](evidence/{stamp}/manifest.json).', '',
        f'Baseline HEAD: `{manifest["gitHead"]}`; input hashes identify the actual model.',
        f'TLC jar SHA-256: `{manifest["jarSha256"]}`.',
        'Each run: 1 worker, seed=1, fp=0, 512 MiB heap; safety is exhaustive BFS, '
        'recovery includes temporal checking with explicit weak fairness.', '',
        '| Case | Expected | Exit | Distinct states | Trace states | Matched |',
        '| --- | --- | ---: | ---: | ---: | --- |']
    for row in results:
        link = f'evidence/{stamp}/{row["name"]}/tlc.txt'
        report.append(f'| [{row["name"]}]({link}) | {row["expect"]} | {row["exitCode"]} | '
                      f'{row["distinct"]} | {row["traceStates"]} | {row["matched"]} |')
    report += ['', 'The legacy/witness cases deliberately violate their named negated invariant. '
               'Mutation cases must fail the specific invariant or sole temporal property; '
               'a parser error, timeout or unrelated failure is never accepted.', '',
               'Recovery starts after fsync and loss, with the original owner/session/account, '
               'current authorization, working disk/network, active fair polling/apply and no new '
               'crashes/context changes. An old UI operation version of 9 must accept a terminal '
               'receipt with version 1. No guarantee covers the pre-fsync crash window, new-ID '
               'resends, arbitrary crashes or backfilling receipts for old screenshots.', '',
               'See [README.md](README.md) for protocol choices, abstraction limits and trace guide.', '',
               '| Input | SHA-256 |', '| --- | --- |']
    report += [f'| `{name}` | `{digest}` |' for name, digest in hashes.items()]
    (HERE / 'RESULTS.md').write_text('\n'.join(report) + '\n')
    print(f'Inputs unchanged={unchanged}; success={success}', flush=True)
    raise SystemExit(0 if success else 1)


if __name__ == '__main__':
    main()
