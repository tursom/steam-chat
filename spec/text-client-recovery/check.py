#!/usr/bin/env python3
"""Bounded TLC checks. Each JVM owns its tmpdir; negative checks require exact property + trace."""
import argparse
import concurrent.futures
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
DEFAULT_JAR = '/root/.cache/tla-reviews/Voucher-20261028-final-v3/tla2tools.jar'

def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def run(case, out, jar, timeout):
    folder = out / case['name']
    folder.mkdir()
    module = case['module']
    shutil.copyfile(out / 'input' / (module + '.tla'), folder / (module + '.tla'))
    cfg = '\n'.join(['SPECIFICATION ' + case.get('spec', 'Spec'), 'CHECK_DEADLOCK FALSE',
                     'CONSTANTS', *[f'  {k} = {json.dumps(v) if isinstance(v,str) else str(v).upper()}'
                                    for k,v in case['constants'].items()],
                     *['INVARIANT ' + x for x in case.get('invariants', [])],
                     *['PROPERTY ' + x for x in case.get('properties', [])], ''])
    (folder / (module + '.cfg')).write_text(cfg)
    with tempfile.TemporaryDirectory(prefix='text-client-recovery-jvm-') as tmp:
        command = ['java', '-Djava.io.tmpdir=' + tmp, '-XX:+UseParallelGC', '-Xmx512m',
                   '-cp', str(jar), 'tlc2.TLC', '-workers', '1', '-seed', '1', '-fp', '0',
                   '-metadir', str(Path(tmp) / 'states'), '-config', module + '.cfg', module]
        start = datetime.datetime.now(datetime.timezone.utc)
        try:
            p = subprocess.run(command, cwd=folder, text=True, capture_output=True, timeout=timeout)
            code, log = p.returncode, p.stdout + p.stderr
        except subprocess.TimeoutExpired as exc:
            code = -1
            log = (exc.stdout or b'').decode() + (exc.stderr or b'').decode() + '\nTIMEOUT\n'
    (folder / 'tlc.txt').write_text(log)
    trace = len(re.findall(r'^State \d+:', log, re.M))
    expect = case.get('expect', 'pass')
    if expect == 'pass':
        matched = (code == 0 and 'Model checking completed. No error has been found.' in log
                   and not re.search(r'^Error:', log, re.M))
    elif case.get('temporalFailure'):
        matched = (code == 13 and 'Temporal properties were violated.' in log
                   and f'PROPERTY {expect}' in cfg and case.get('properties') == [expect]
                   and trace >= 2 and ('Back to state' in log or 'Stuttering' in log))
    else:
        matched = code == 12 and f'Invariant {expect} is violated.' in log and trace >= 2
    checks = case.get('traceContains', [])
    matched = matched and all(re.search(x, log, re.M) for x in checks)
    actions = re.findall(r'^State \d+: <(\w+)', log, re.M)
    cursor = iter(actions)
    ordered = all(any(actual == wanted for actual in cursor) for wanted in case.get('traceOrder', []))
    matched = matched and ordered
    counts = re.search(r'([\d,]+) states generated, ([\d,]+) distinct states found', log)
    matched = matched and counts is not None and int(counts.group(2).replace(',', '')) > 0
    result = dict(case, exitCode=code, matched=bool(matched), traceStates=trace,
                  traceActions=actions, traceOrderMatched=ordered,
                  generated=counts.group(1) if counts else None,
                  distinct=counts.group(2) if counts else None,
                  seconds=round((datetime.datetime.now(datetime.timezone.utc)-start).total_seconds(),2),
                  command=command, modelSha256=sha(folder/(module+'.tla')),
                  configSha256=sha(folder/(module+'.cfg')), logSha256=sha(folder/'tlc.txt'))
    (folder / 'result.json').write_text(json.dumps(result, indent=2)+'\n')
    print(f'{"OK" if matched else "FAIL"} {case["name"]}: exit={code}, states={result["distinct"]}, trace={trace}', flush=True)
    return result

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--jar', default=os.environ.get('TLA2TOOLS_JAR',DEFAULT_JAR))
    ap.add_argument('--case', action='append', help='Repeatable exact case name; partial report only')
    ap.add_argument('--jobs', type=int, default=2)
    ap.add_argument('--timeout', type=int, default=120)
    args = ap.parse_args()
    jar = Path(args.jar).resolve()
    if not jar.is_file():
        ap.error('TLC jar does not exist')
    cases = json.loads((HERE/'cases.json').read_text())
    if args.case:
        missing = set(args.case) - {c['name'] for c in cases}
        if missing:
            ap.error('unknown case: ' + ', '.join(sorted(missing)))
        cases = [c for c in cases if c['name'] in args.case]
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    out = HERE / 'evidence' / stamp
    (out/'input').mkdir(parents=True)
    sources = [*HERE.glob('*.tla'), HERE/'cases.json', HERE/'check.py', HERE/'README.md', HERE/'SOURCE_BASELINE.json']
    sources = [p for p in sources if p.exists()]
    hashes = {p.name:sha(p) for p in sources}
    for p in sources:
        shutil.copyfile(p, out/'input'/p.name)
    print('Evidence: ' + str(out), flush=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.jobs) as pool:
        results = list(pool.map(lambda c: run(c,out,jar,args.timeout), cases))
    unchanged = all(sha(HERE/name)==v for name,v in hashes.items())
    baseline = json.loads((out/'input'/'SOURCE_BASELINE.json').read_text())
    source_unchanged = all(sha(HERE.parent.parent/name) == value for name,value in baseline['files'].items())
    success = unchanged and source_unchanged and all(r['matched'] for r in results)
    manifest = dict(success=success, inputsUnchanged=unchanged, observedSourcesUnchanged=source_unchanged, inputs=hashes,
                    jar=str(jar), jarSha256=sha(jar), results=results,
                    gitHead=subprocess.check_output(['git','rev-parse','HEAD'],cwd=HERE,text=True).strip(),
                    javaVersion=subprocess.run(['java','-version'],capture_output=True,text=True).stderr,
                    scope='finite abstract protocol only; no product execution')
    (out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
    report = ['# TLC results', '', f'All expectations matched: **{success}**. Input hashes unchanged: **{unchanged}**.',
              '', f'Evidence: [{stamp}](evidence/{stamp}/manifest.json).', '',
              '| Case | Expected | Exit | Distinct states | Trace states | Seconds | Matched |',
              '| --- | --- | ---: | ---: | ---: | ---: | --- |']
    for r in results:
        report.append(f'| [{r["name"]}](evidence/{stamp}/{r["name"]}/tlc.txt) | {r.get("expect","pass")} | {r["exitCode"]} | {r["distinct"]} | {r["traceStates"]} | {r["seconds"]} | {r["matched"]} |')
    report += ['', 'Bounded checks, not an unbounded or implementation proof. See README for assumptions.', '']
    name = 'PARTIAL.md' if args.case else 'RESULTS.md'
    (HERE/name).write_text('\n'.join(report))
    (out/'REPORT.md').write_text('\n'.join(report))
    artifacts = sorted(p for p in out.rglob('*') if p.is_file())
    (out/'SHA256SUMS').write_text(''.join(f'{sha(p)}  {p.relative_to(out)}\n' for p in artifacts))
    if not args.case:
        root_artifacts = [*sources, HERE/'RESULTS.md', out/'manifest.json', out/'SHA256SUMS']
        (HERE/'SHA256SUMS').write_text(''.join(f'{sha(p)}  {p.relative_to(HERE)}\n' for p in root_artifacts))
    raise SystemExit(0 if success else 1)

if __name__ == '__main__':
    main()
