# Bounded TLC results

All expectations matched: **True**; cases: 74.
Input/historical baseline/artifact hashes verified: True/True/True.
Current product files match historical baseline: False (informational; parent implementation is in progress).
Maximum distinct states: **8,521**; maximum generated states: **25,407**.
All cases use isolated JVM temp/state directories, removed after execution. No state/depth limits.

Evidence: [manifest](evidence/20261201T014713463575Z/manifest.json).

| Case | Expected | Exit | Distinct | Trace | Seconds | Matched |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [safety-normal](evidence/20261201T014713463575Z/safety-normal/tlc.txt) | pass | 0 | 78 | 0 | 0.81 | True |
| [safety-rate](evidence/20261201T014713463575Z/safety-rate/tlc.txt) | pass | 0 | 781 | 0 | 0.9 | True |
| [safety-repeat](evidence/20261201T014713463575Z/safety-repeat/tlc.txt) | pass | 0 | 1754 | 0 | 0.9 | True |
| [safety-late](evidence/20261201T014713463575Z/safety-late/tlc.txt) | pass | 0 | 1202 | 0 | 0.84 | True |
| [safety-race](evidence/20261201T014713463575Z/safety-race/tlc.txt) | pass | 0 | 1611 | 0 | 0.88 | True |
| [safety-ambiguous](evidence/20261201T014713463575Z/safety-ambiguous/tlc.txt) | pass | 0 | 8521 | 0 | 1.14 | True |
| [safety-ambiguous-repeat](evidence/20261201T014713463575Z/safety-ambiguous-repeat/tlc.txt) | pass | 0 | 2423 | 0 | 0.89 | True |
| [safety-unknown](evidence/20261201T014713463575Z/safety-unknown/tlc.txt) | pass | 0 | 74 | 0 | 0.82 | True |
| [safety-recovered](evidence/20261201T014713463575Z/safety-recovered/tlc.txt) | pass | 0 | 74 | 0 | 0.77 | True |
| [safety-transport](evidence/20261201T014713463575Z/safety-transport/tlc.txt) | pass | 0 | 74 | 0 | 0.79 | True |
| [safety-auth](evidence/20261201T014713463575Z/safety-auth/tlc.txt) | pass | 0 | 74 | 0 | 0.76 | True |
| [safety-version0](evidence/20261201T014713463575Z/safety-version0/tlc.txt) | pass | 0 | 92 | 0 | 0.79 | True |
| [safety-notretryable](evidence/20261201T014713463575Z/safety-notretryable/tlc.txt) | pass | 0 | 92 | 0 | 0.75 | True |
| [safety-wrongcode](evidence/20261201T014713463575Z/safety-wrongcode/tlc.txt) | pass | 0 | 74 | 0 | 0.78 | True |
| [safety-restore](evidence/20261201T014713463575Z/safety-restore/tlc.txt) | pass | 0 | 66 | 0 | 0.74 | True |
| [safety-interrupt](evidence/20261201T014713463575Z/safety-interrupt/tlc.txt) | pass | 0 | 5631 | 0 | 1.12 | True |
| [safety-extension](evidence/20261201T014713463575Z/safety-extension/tlc.txt) | pass | 0 | 5345 | 0 | 1.05 | True |
| [safety-stale](evidence/20261201T014713463575Z/safety-stale/tlc.txt) | pass | 0 | 781 | 0 | 0.93 | True |
| [safety-future](evidence/20261201T014713463575Z/safety-future/tlc.txt) | pass | 0 | 1711 | 0 | 1.0 | True |
| [safety-stale-race](evidence/20261201T014713463575Z/safety-stale-race/tlc.txt) | pass | 0 | 1818 | 0 | 1.27 | True |
| [safety-mixed-unknown](evidence/20261201T014713463575Z/safety-mixed-unknown/tlc.txt) | pass | 0 | 1280 | 0 | 1.06 | True |
| [safety-mixed-readfault](evidence/20261201T014713463575Z/safety-mixed-readfault/tlc.txt) | pass | 0 | 1141 | 0 | 0.85 | True |
| [safety-old-capability](evidence/20261201T014713463575Z/safety-old-capability/tlc.txt) | pass | 0 | 171 | 0 | 0.79 | True |
| [safety-old-capability-late-ack](evidence/20261201T014713463575Z/safety-old-capability-late-ack/tlc.txt) | pass | 0 | 302 | 0 | 0.74 | True |
| [witness-old-capability-late-get-only](evidence/20261201T014713463575Z/witness-old-capability-late-get-only/tlc.txt) | WBackground | 12 | 32 | 7 | 0.74 | True |
| [healthy-live-normal](evidence/20261201T014713463575Z/healthy-live-normal/tlc.txt) | pass | 0 | 9 | 0 | 0.76 | True |
| [healthy-live-rate](evidence/20261201T014713463575Z/healthy-live-rate/tlc.txt) | pass | 0 | 31 | 0 | 0.84 | True |
| [repeat-stops](evidence/20261201T014713463575Z/repeat-stops/tlc.txt) | pass | 0 | 90 | 0 | 0.75 | True |
| [witness-normal](evidence/20261201T014713463575Z/witness-normal/tlc.txt) | WNormal | 12 | 9 | 7 | 0.69 | True |
| [witness-rate](evidence/20261201T014713463575Z/witness-rate/tlc.txt) | WRate | 12 | 30 | 15 | 0.72 | True |
| [witness-three-retries](evidence/20261201T014713463575Z/witness-three-retries/tlc.txt) | WRepeated | 12 | 72 | 29 | 0.72 | True |
| [witness-late-ack](evidence/20261201T014713463575Z/witness-late-ack/tlc.txt) | WLate | 12 | 14 | 8 | 0.68 | True |
| [witness-ambiguous-503-readonly](evidence/20261201T014713463575Z/witness-ambiguous-503-readonly/tlc.txt) | WAmbiguous | 12 | 312 | 14 | 0.78 | True |
| [witness-503-second-rate-stays-readonly](evidence/20261201T014713463575Z/witness-503-second-rate-stays-readonly/tlc.txt) | WAmbiguousAgain | 12 | 58 | 15 | 0.78 | True |
| [witness-parallel-loser-queries](evidence/20261201T014713463575Z/witness-parallel-loser-queries/tlc.txt) | WRace | 12 | 56 | 15 | 0.73 | True |
| [witness-new-account-cooldown](evidence/20261201T014713463575Z/witness-new-account-cooldown/tlc.txt) | WExtension | 12 | 152 | 27 | 0.73 | True |
| [witness-sdk-rejection-consumes-write](evidence/20261201T014713463575Z/witness-sdk-rejection-consumes-write/tlc.txt) | WSDKRejected | 12 | 136 | 23 | 0.78 | True |
| [witness-captured-version-loses-new-failed-race](evidence/20261201T014713463575Z/witness-captured-version-loses-new-failed-race/tlc.txt) | WRequestRace | 12 | 38 | 14 | 0.73 | True |
| [witness-unknown-new-failed-sent-stays-inactive](evidence/20261201T014713463575Z/witness-unknown-new-failed-sent-stays-inactive/tlc.txt) | WMixed | 12 | 152 | 10 | 0.74 | True |
| [witness-readfault-new-failed-sent-stays-inactive](evidence/20261201T014713463575Z/witness-readfault-new-failed-sent-stays-inactive/tlc.txt) | WMixed | 12 | 135 | 10 | 0.74 | True |
| [witness-same-view-no-restart](evidence/20261201T014713463575Z/witness-same-view-no-restart/tlc.txt) | WStale | 12 | 29 | 15 | 0.77 | True |
| [witness-future-retry-at](evidence/20261201T014713463575Z/witness-future-retry-at/tlc.txt) | WFuture | 12 | 82 | 17 | 0.72 | True |
| [witness-restored-readonly](evidence/20261201T014713463575Z/witness-restored-readonly/tlc.txt) | WBackground | 12 | 5 | 3 | 0.74 | True |
| [witness-stopped-at-barrier](evidence/20261201T014713463575Z/witness-stopped-at-barrier/tlc.txt) | WStopped | 12 | 446 | 9 | 0.72 | True |
| [witness-read-error-later-get-only](evidence/20261201T014713463575Z/witness-read-error-later-get-only/tlc.txt) | WReadError | 12 | 2569 | 14 | 0.82 | True |
| [mutant-unknown](evidence/20261201T014713463575Z/mutant-unknown/tlc.txt) | AutoContract | 12 | 21 | 6 | 0.72 | True |
| [mutant-transport-loss](evidence/20261201T014713463575Z/mutant-transport-loss/tlc.txt) | AutoContract | 12 | 21 | 6 | 0.77 | True |
| [mutant-recovered-unknown](evidence/20261201T014713463575Z/mutant-recovered-unknown/tlc.txt) | AutoContract | 12 | 21 | 6 | 0.7 | True |
| [mutant-auth](evidence/20261201T014713463575Z/mutant-auth/tlc.txt) | AutoContract | 12 | 44 | 8 | 0.71 | True |
| [mutant-version-zero](evidence/20261201T014713463575Z/mutant-version-zero/tlc.txt) | AutoContract | 12 | 47 | 8 | 0.7 | True |
| [mutant-nonretryable](evidence/20261201T014713463575Z/mutant-nonretryable/tlc.txt) | AutoContract | 12 | 47 | 8 | 0.74 | True |
| [mutant-other-failed-code](evidence/20261201T014713463575Z/mutant-other-failed-code/tlc.txt) | AutoContract | 12 | 44 | 8 | 0.75 | True |
| [mutant-restore-execution](evidence/20261201T014713463575Z/mutant-restore-execution/tlc.txt) | AutoContract | 12 | 50 | 6 | 0.7 | True |
| [mutant-revive-stopped](evidence/20261201T014713463575Z/mutant-revive-stopped/tlc.txt) | AutoContract | 12 | 667 | 10 | 0.75 | True |
| [mutant-retry-after-ambiguous-503](evidence/20261201T014713463575Z/mutant-retry-after-ambiguous-503/tlc.txt) | AutoContract | 12 | 1194 | 18 | 0.78 | True |
| [mutant-capability](evidence/20261201T014713463575Z/mutant-capability/tlc.txt) | AutoContract | 12 | 75 | 9 | 0.71 | True |
| [mutant-retry-budget](evidence/20261201T014713463575Z/mutant-retry-budget/tlc.txt) | Bounded | 12 | 1540 | 33 | 0.86 | True |
| [mutant-deadline](evidence/20261201T014713463575Z/mutant-deadline/tlc.txt) | Bounded | 12 | 333 | 14 | 0.77 | True |
| [mutant-stale-relative-delay](evidence/20261201T014713463575Z/mutant-stale-relative-delay/tlc.txt) | AbsoluteCooldown | 12 | 21 | 6 | 0.71 | True |
| [mutant-cas-double-winner](evidence/20261201T014713463575Z/mutant-cas-double-winner/tlc.txt) | SingleCASWinner | 12 | 154 | 11 | 0.74 | True |
| [mutant-blind-conflict](evidence/20261201T014713463575Z/mutant-blind-conflict/tlc.txt) | NoBlindConflict | 12 | 214 | 12 | 0.75 | True |
| [mutant-early-sdk](evidence/20261201T014713463575Z/mutant-early-sdk/tlc.txt) | NoEarlySDK | 12 | 386 | 13 | 0.77 | True |
| [mutant-early-retry-barrier](evidence/20261201T014713463575Z/mutant-early-retry-barrier/tlc.txt) | NoEarlyRetry | 12 | 181 | 11 | 0.77 | True |
| [mutant-new-id](evidence/20261201T014713463575Z/mutant-new-id/tlc.txt) | SameIdentity | 12 | 75 | 9 | 0.77 | True |
| [mutant-replay-prefix](evidence/20261201T014713463575Z/mutant-replay-prefix/tlc.txt) | PrefixNeverReplayed | 12 | 20 | 6 | 0.7 | True |
| [mutant-background-suffix](evidence/20261201T014713463575Z/mutant-background-suffix/tlc.txt) | Continuation | 12 | 2618 | 14 | 0.85 | True |
| [mutant-stale-cas](evidence/20261201T014713463575Z/mutant-stale-cas/tlc.txt) | RequestEnvelope | 12 | 449 | 15 | 0.82 | True |
| [mutant-mutable-envelope](evidence/20261201T014713463575Z/mutant-mutable-envelope/tlc.txt) | RequestEnvelope | 12 | 273 | 13 | 0.75 | True |
| [budget-boundary-no-global-liveness](evidence/20261201T014713463575Z/budget-boundary-no-global-liveness/tlc.txt) | EventuallySent | 13 | 781 | 14 | 1.02 | True |
| [batch-global-budget-safety](evidence/20261201T014713463575Z/batch-global-budget-safety/tlc.txt) | pass | 0 | 2933 | 0 | 0.86 | True |
| [witness-budget-across-segments](evidence/20261201T014713463575Z/witness-budget-across-segments/tlc.txt) | WAcrossSegments | 12 | 1055 | 16 | 0.73 | True |
| [witness-budget-stops-suffix](evidence/20261201T014713463575Z/witness-budget-stops-suffix/tlc.txt) | WStoppedSuffix | 12 | 1057 | 16 | 0.73 | True |
| [mutant-per-segment-budget-reset](evidence/20261201T014713463575Z/mutant-per-segment-budget-reset/tlc.txt) | InvocationBudget | 12 | 1351 | 17 | 0.72 | True |
| [mutant-per-segment-deadline-reset](evidence/20261201T014713463575Z/mutant-per-segment-deadline-reset/tlc.txt) | OriginalDeadline | 12 | 10 | 4 | 0.69 | True |

Finite abstract protocol checks; not an implementation or unbounded timing proof.
