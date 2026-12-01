#!/usr/bin/env python3
"""Small exhaustive TLC matrix; exact exits/properties/nonempty traces and hashes."""
import argparse
import concurrent.futures
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
DEFAULT_JAR = '/root/.cache/tla-reviews/Voucher-20261028-final-v3/tla2tools.jar'
SAFETY = ['TypeOK', 'AutoContract', 'SameIdentity', 'Bounded', 'AbsoluteCooldown',
          'NoEarlySDK', 'NoEarlyRetry', 'SingleCASWinner', 'NoBlindConflict', 'PrefixNeverReplayed',
          'Confirmed', 'Continuation', 'RequestEnvelope', 'StickyInactive']


def matrix():
    cases = []

    def add(name, scenario='rate', bug='none', cap=True, spec='Spec',
            invariants=None, properties=None, expect=None, order=(), contains=(), final_contains=()):
        cases.append(dict(name=name, constants=dict(Bug=bug, Scenario=scenario, Cap=cap,
                          MaxRetries=3, Budget=6), spec=spec,
                          invariants=SAFETY if invariants is None and not properties else invariants or [],
                          properties=properties or [], expect=expect, order=order, contains=contains,
                          finalContains=final_contains))

    for scenario in ['normal', 'rate', 'repeat', 'late', 'race', 'ambiguous', 'ambiguous-repeat', 'unknown',
                     'recovered', 'transport', 'auth', 'version0', 'notretryable',
                     'wrongcode', 'restore', 'interrupt', 'extension', 'stale', 'future',
                     'stale-race', 'mixed-unknown', 'mixed-readfault']:
        add('safety-' + scenario, scenario)
    add('safety-old-capability', cap=False)
    add('safety-old-capability-late-ack', 'late', cap=False)
    add('witness-old-capability-late-get-only', 'late', cap=False,
        invariants=['WBackground'], expect='WBackground', order=['Rate84', 'Observe', 'Ack', 'Observe'])
    for scenario in ['normal', 'rate']:
        add('healthy-live-' + scenario, scenario, spec='HealthySpec', properties=['EventuallyImages'])
    add('repeat-stops', 'repeat', spec='HealthySpec', properties=['EventuallyStops'])

    witnesses = [
        ('normal', 'normal', 'WNormal', ['FirstAck', 'OriginalSDK', 'Ack', 'ContinueSuffix', 'ContinueImages']),
        ('rate', 'rate', 'WRate', ['FirstAck', 'OriginalSDK', 'Rate84', 'Observe', 'HealthyTick',
                                 'WaitReady', 'BarrierRead', 'AutoRetry', 'ServerCAS', 'RetrySDK', 'Ack', 'ContinueSuffix']),
        ('three-retries', 'repeat', 'WRepeated', ['Rate84', 'AutoRetry', 'RetrySDK', 'Rate84',
                                                'AutoRetry', 'RetrySDK', 'Rate84', 'AutoRetry', 'RetrySDK', 'Rate84', 'Exhaust']),
        ('late-ack', 'late', 'WLate', ['Rate84', 'Observe', 'Ack', 'Observe', 'ContinueSuffix']),
        ('ambiguous-503-readonly', 'ambiguous', 'WAmbiguous', ['AutoRetry', 'ServerCAS', 'Ambiguous503', 'Ack', 'Observe']),
        ('503-second-rate-stays-readonly', 'ambiguous-repeat', 'WAmbiguousAgain',
         ['AutoRetry', 'ServerCAS', 'Ambiguous503', 'Rate84', 'Ack', 'Observe']),
        ('parallel-loser-queries', 'race', 'WRace', ['AutoRetry', 'ContenderCAS', 'ServerCAS', 'Observe', 'ContinueSuffix']),
        ('new-account-cooldown', 'extension', 'WExtension', ['WaitReady', 'NewAccountRate', 'ReleaseOtherTask',
                                                         'AutoRetry', 'ServerCAS', 'NewAccountRate', 'SDKRejected',
                                                         'Observe', 'AutoRetry', 'ServerCAS', 'RetrySDK', 'Ack', 'ContinueSuffix']),
        ('sdk-rejection-consumes-write', 'extension', 'WSDKRejected',
         ['AutoRetry', 'ServerCAS', 'NewAccountRate', 'SDKRejected', 'Observe',
          'AutoRetry', 'ServerCAS', 'RetrySDK', 'Ack', 'ContinueSuffix']),
        ('captured-version-loses-new-failed-race', 'stale-race', 'WRequestRace',
         ['AutoRetry', 'ContenderCAS', 'NewAccountRate', 'SDKRejected', 'Observe', 'ServerCAS']),
        ('unknown-new-failed-sent-stays-inactive', 'mixed-unknown', 'WMixed',
         ['Rate84', 'Observe', 'MixedStop', 'AdversarialFailedView', 'Observe', 'Ack', 'Observe']),
        ('readfault-new-failed-sent-stays-inactive', 'mixed-readfault', 'WMixed',
         ['Rate84', 'Observe', 'MixedStop', 'AdversarialFailedView', 'Observe', 'Ack', 'Observe']),
        ('same-view-no-restart', 'stale', 'WStale', ['Rate84', 'Observe', 'HealthyTick', 'Observe', 'AutoRetry', 'ContinueSuffix']),
        ('future-retry-at', 'future', 'WFuture', ['Rate84', 'Observe', 'FutureRetryAt', 'Observe', 'AutoRetry', 'ContinueSuffix']),
        ('restored-readonly', 'restore', 'WBackground', ['Ack', 'Observe']),
        ('stopped-at-barrier', 'interrupt', 'WStopped', ['BarrierRead', 'Interrupt']),
        ('read-error-later-get-only', 'interrupt', 'WReadError', ['AutoRetry', 'Interrupt', 'Observe']),
    ]
    for name, scenario, prop, order in witnesses:
        # HealthyTick avoids unrelated deadline races in intended path witnesses.
        spec = 'HealthySpec' if scenario not in {'interrupt', 'restore', 'mixed-unknown', 'mixed-readfault'} else 'Spec'
        add('witness-' + name, scenario, spec=spec, invariants=[prop], expect=prop, order=order)

    mutants = [
        ('unknown', 'unknown', 'unknown-retry', 'AutoContract'),
        ('transport-loss', 'transport', 'unknown-retry', 'AutoContract'),
        ('recovered-unknown', 'recovered', 'unknown-retry', 'AutoContract'),
        ('auth', 'auth', 'eligibility', 'AutoContract'),
        ('version-zero', 'version0', 'eligibility', 'AutoContract'),
        ('nonretryable', 'notretryable', 'eligibility', 'AutoContract'),
        ('other-failed-code', 'wrongcode', 'eligibility', 'AutoContract'),
        ('restore-execution', 'restore', 'revive', 'AutoContract'),
        ('revive-stopped', 'interrupt', 'revive', 'AutoContract'),
        ('retry-after-ambiguous-503', 'ambiguous-repeat', 'revive', 'AutoContract'),
        ('capability', 'rate', 'capability', 'AutoContract'),
        ('retry-budget', 'repeat', 'budget', 'Bounded'),
        ('deadline', 'rate', 'deadline', 'Bounded'),
        ('stale-relative-delay', 'stale', 'stale-delay', 'AbsoluteCooldown'),
        ('cas-double-winner', 'race', 'cas', 'SingleCASWinner'),
        ('blind-conflict', 'race', 'blind-conflict', 'NoBlindConflict'),
        ('early-sdk', 'extension', 'sdk-barrier', 'NoEarlySDK'),
        ('early-retry-barrier', 'extension', 'barrier', 'NoEarlyRetry'),
        ('new-id', 'rate', 'identity', 'SameIdentity'),
        ('replay-prefix', 'rate', 'prefix', 'PrefixNeverReplayed'),
        ('background-suffix', 'ambiguous', 'background-continue', 'Continuation'),
    ]
    for name, scenario, bug, prop in mutants:
        add('mutant-' + name, scenario, bug, cap=(bug != 'capability'), invariants=[prop], expect=prop)
    for bug in ['stale-cas', 'mutable-envelope']:
        add('mutant-' + bug, 'stale-race', bug, invariants=['RequestEnvelope'], expect='RequestEnvelope',
            order=['AutoRetry', 'ContenderCAS', 'NewAccountRate', 'SDKRejected', 'Observe']
                  + (['ServerCAS'] if bug == 'stale-cas' else []),
            final_contains=[r'requestEnvelope\s*\|-> 2', r'version\s*\|-> 4']
                           + ([r'staleAccepted\s*\|-> TRUE', r'requestVersion\s*\|-> 2']
                              if bug == 'stale-cas' else [r'requestVersion\s*\|-> 4']))
    add('budget-boundary-no-global-liveness', 'rate', spec='TimedSpec',
        properties=['EventuallySent'], expect='EventuallySent',
        contains=[r'reason\s*\|-> "deadline"', r'now\s*\|-> 6'])
    # Separate small composition check: the same budget crosses segment boundaries.
    for name, bug, prop, expect, order in [
        ('batch-global-budget-safety', 'none', None, None, []),
        ('witness-budget-across-segments', 'none', 'WAcrossSegments', 'WAcrossSegments',
         ['Ack', 'Advance', 'Retry', 'Retry', 'Ack', 'Advance', 'Retry', 'Ack', 'Finish']),
        ('witness-budget-stops-suffix', 'none', 'WStoppedSuffix', 'WStoppedSuffix', ['Advance', 'Retry', 'Stop']),
        ('mutant-per-segment-budget-reset', 'segment-reset', 'InvocationBudget', 'InvocationBudget', ['Advance', 'Retry']),
        ('mutant-per-segment-deadline-reset', 'deadline-reset', 'OriginalDeadline', 'OriginalDeadline', ['Tick', 'Advance']),
    ]:
        add(name, bug=bug, invariants=[prop] if prop else ['TypeOK', 'InvocationBudget', 'OriginalDeadline', 'PrefixFrozen'],
            expect=expect, order=order)
        cases[-1]['module'] = 'CallerBudget'
    return cases


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(case, out, jar, timeout):
    folder = out / case['name']
    folder.mkdir()
    module = case.get('module', 'RateRecovery')
    cfg = '\n'.join(['SPECIFICATION ' + case['spec'], 'CHECK_DEADLOCK FALSE', 'CONSTANTS',
                    *[f'  {k} = {json.dumps(v) if isinstance(v, str) else str(v).upper()}'
                      for k, v in case['constants'].items()],
                    *['INVARIANT ' + p for p in case['invariants']],
                    *['PROPERTY ' + p for p in case['properties']], ''])
    (folder / (module + '.cfg')).write_text(cfg)
    start = dt.datetime.now(dt.timezone.utc)
    with tempfile.TemporaryDirectory(prefix='rate-recovery-') as tmp:
        work = Path(tmp)
        shutil.copyfile(out / 'input' / (module + '.tla'), work / (module + '.tla'))
        shutil.copyfile(folder / (module + '.cfg'), work / (module + '.cfg'))
        command = ['java', '-Djava.io.tmpdir=' + tmp, '-XX:+UseParallelGC', '-Xmx384m',
                   '-cp', str(jar), 'tlc2.TLC', '-workers', '1', '-seed', '1', '-fp', '0',
                   '-metadir', str(work / 'states'), '-config', module + '.cfg', module]
        try:
            proc = subprocess.run(command, cwd=work, capture_output=True, text=True, timeout=timeout)
            code, log = proc.returncode, proc.stdout + proc.stderr
        except subprocess.TimeoutExpired as exc:
            def text(value):
                return value.decode(errors='replace') if isinstance(value, bytes) else value or ''
            code, log = -1, text(exc.stdout) + text(exc.stderr) + '\nTIMEOUT\n'
    (folder / 'tlc.txt').write_text(log)
    temp_removed = not Path(tmp).exists()
    trace = len(re.findall(r'^State \d+:', log, re.M))
    actions = re.findall(r'^State \d+: <(\w+)', log, re.M)
    cursor = iter(actions)
    ordered = all(any(actual == wanted for actual in cursor) for wanted in case['order'])
    expect = case['expect']
    if not expect:
        matched = code == 0 and 'Model checking completed. No error has been found.' in log and 'Error:' not in log
    elif case['properties']:
        matched = (code == 13 and case['properties'] == [expect]
                   and 'Temporal properties were violated.' in log
                   and trace >= 2 and ('Back to state' in log or 'Stuttering' in log))
    else:
        matched = (code == 12 and case['invariants'] == [expect]
                   and re.findall(r'Invariant (\w+) is violated\.', log) == [expect] and trace >= 2)
    counts = re.search(r'([\d,]+) states generated, ([\d,]+) distinct states found', log)
    final_state = re.split(r'^State \d+:', log, flags=re.M)[-1] if trace else ''
    matched = bool(matched and ordered and all(re.search(x, log, re.M) for x in case['contains'])
                   and all(re.search(x, final_state, re.M) for x in case['finalContains'])
                   and temp_removed and counts and int(counts[2].replace(',', '')) > 0)
    result = dict(case, matched=matched, exitCode=code, traceStates=trace, traceActions=actions,
                  orderMatched=ordered, generated=int(counts[1].replace(',', '')) if counts else None,
                  distinct=int(counts[2].replace(',', '')) if counts else None,
                  seconds=round((dt.datetime.now(dt.timezone.utc) - start).total_seconds(), 2),
                  jvmTempDirectory=tmp, tempRemoved=temp_removed,
                  command=command, modelSha256=sha(out / 'input' / (module + '.tla')),
                  configSha256=sha(folder / (module + '.cfg')), logSha256=sha(folder / 'tlc.txt'))
    (folder / 'result.json').write_text(json.dumps(result, indent=2) + '\n')
    print(f'{"OK" if matched else "FAIL"} {case["name"]}: exit={code}, states={result["distinct"]}, trace={trace}', flush=True)
    return result


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--jar', default=os.environ.get('TLA2TOOLS_JAR', DEFAULT_JAR))
    ap.add_argument('--case', action='append')
    ap.add_argument('--jobs', type=int, default=2, choices=range(1, 5))
    ap.add_argument('--timeout', type=int, default=45)
    args = ap.parse_args()
    jar = Path(args.jar).resolve()
    if not jar.is_file():
        ap.error('missing TLC jar')
    cases = matrix()
    if args.case:
        if set(args.case) - {c['name'] for c in cases}:
            ap.error('unknown case')
        cases = [c for c in cases if c['name'] in args.case]
    stamp = dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    out = HERE / 'evidence' / stamp
    (out / 'input').mkdir(parents=True)
    sources = [HERE / n for n in ['RateRecovery.tla', 'CallerBudget.tla', 'check.py', 'README.md',
                                 'SOURCE_BASELINE.json', 'IMPLEMENTATION_MAPPING.md']]
    hashes = {p.name: sha(p) for p in sources}
    jar_hash = sha(jar)
    for p in sources:
        shutil.copyfile(p, out / 'input' / p.name)
    (out / 'cases.json').write_text(json.dumps(cases, indent=2) + '\n')
    print('Evidence: ' + str(out), flush=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.jobs) as pool:
        results = list(pool.map(lambda c: run(c, out, jar, args.timeout), cases))
    unchanged = all(sha(HERE / n) == h and sha(out / 'input' / n) == h for n, h in hashes.items())
    jar_unchanged = sha(jar) == jar_hash
    baseline = json.loads((out / 'input' / 'SOURCE_BASELINE.json').read_text())
    sources_unchanged = all(sha(ROOT / n) == h for n, h in baseline['files'].items())
    # Baseline is historical provenance. The parent is implementing product
    # changes concurrently; verify committed blobs, never rewrite that baseline.
    historical_verified = all(hashlib.sha256(subprocess.check_output(
        ['git', 'show', baseline['gitHead'] + ':' + n], cwd=ROOT)).hexdigest() == h
        for n, h in baseline['files'].items())
    # Re-read saved artifacts, not just the in-memory values or exit status.
    saved_valid = all(sha(out / r['name'] / (r.get('module', 'RateRecovery') + '.cfg')) == r['configSha256']
                      and sha(out / r['name'] / 'tlc.txt') == r['logSha256']
                      and json.loads((out / r['name'] / 'result.json').read_text())['matched'] == r['matched']
                      for r in results)
    success = unchanged and jar_unchanged and historical_verified and saved_valid and all(r['matched'] for r in results)
    max_distinct = max(r['distinct'] or 0 for r in results)
    max_generated = max(r['generated'] or 0 for r in results)
    manifest = dict(success=success, partial=bool(args.case), inputsUnchanged=unchanged,
                    observedSourcesUnchanged=sources_unchanged, savedArtifactsVerified=saved_valid,
                    historicalBaselineVerified=historical_verified, baselineGitHead=baseline['gitHead'],
                    maxDistinctStates=max_distinct, maxGeneratedStates=max_generated,
                    inputs=hashes, jar=str(jar), jarSha256=jar_hash, jarUnchanged=jar_unchanged, results=results,
                    gitHead=subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip(),
                    javaVersion=subprocess.run(['java', '-version'], capture_output=True, text=True).stderr)
    (out / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    report = ['# Bounded TLC results', '', f'All expectations matched: **{success}**; cases: {len(results)}.',
              f'Input/historical baseline/artifact hashes verified: {unchanged}/{historical_verified}/{saved_valid}.',
              f'Current product files match historical baseline: {sources_unchanged} (informational; parent implementation is in progress).',
              f'Maximum distinct states: **{max_distinct:,}**; maximum generated states: **{max_generated:,}**.',
              'All cases use isolated JVM temp/state directories, removed after execution. No state/depth limits.', '',
              f'Evidence: [manifest](evidence/{stamp}/manifest.json).', '',
              '| Case | Expected | Exit | Distinct | Trace | Seconds | Matched |',
              '| --- | --- | ---: | ---: | ---: | ---: | --- |']
    for r in results:
        report.append(f'| [{r["name"]}](evidence/{stamp}/{r["name"]}/tlc.txt) | {r["expect"] or "pass"} | '
                      f'{r["exitCode"]} | {r["distinct"]} | {r["traceStates"]} | {r["seconds"]} | {r["matched"]} |')
    report += ['', 'Finite abstract protocol checks; not an implementation or unbounded timing proof.', '']
    (HERE / ('PARTIAL.md' if args.case else 'RESULTS.md')).write_text('\n'.join(report))
    # One shared model snapshot, no copied state databases or JVM archives.
    artifacts = sorted(p for p in out.rglob('*') if p.is_file())
    sums = {str(p.relative_to(out)): sha(p) for p in artifacts}
    (out / 'SHA256SUMS').write_text(''.join(f'{h}  {n}\n' for n, h in sums.items()))
    if not all(sha(out / n) == h for n, h in sums.items()):
        raise RuntimeError('final artifact hash verification failed')
    print(f'Validated {len(sums)} artifact hashes; success={success}', flush=True)
    raise SystemExit(0 if success else 1)


if __name__ == '__main__':
    main()
