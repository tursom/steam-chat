# Text send operations — TLC results

**PASS: all cases matched expectations**. Independent bounded protocol models only; this is not product implementation verification.

Evidence: [20261128T081241027198Z](evidence/20261128T081241027198Z/manifest.json).

Baseline HEAD: `19c60b73908a1aaf4d91d1190abdcefe7ac5baad`.
Jar SHA-256: `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.
Each Java process: independent java.io.tmpdir, 512 MiB heap, one worker, seed=1, fp=0. Safety is exhaustive BFS; conditional recovery uses explicit weak fairness. Deadlock checking is disabled: quiescent finite workflows are permitted.

| Case | Expected | Exit | Distinct | Trace states | Matched |
| --- | --- | ---: | ---: | ---: | --- |
| [fixed-fault-matrix](evidence/20261128T081241027198Z/fixed-fault-matrix/tlc.txt) | pass | 0 | 47106 | 0 | True |
| [fixed-two-operations-one-restart](evidence/20261128T081241027198Z/fixed-two-operations-one-restart/tlc.txt) | pass | 0 | 1379 | 0 | True |
| [fixed-replacement-cas](evidence/20261128T081241027198Z/fixed-replacement-cas/tlc.txt) | pass | 0 | 4306 | 0 | True |
| [fixed-ui-segments](evidence/20261128T081241027198Z/fixed-ui-segments/tlc.txt) | pass | 0 | 1729 | 0 | True |
| [fixed-low-version-recovery](evidence/20261128T081241027198Z/fixed-low-version-recovery/tlc.txt) | pass | 0 | 4 | 0 | True |
| [witness-intent-before-submit-crash](evidence/20261128T081241027198Z/witness-intent-before-submit-crash/tlc.txt) | NoIntentBeforeSubmitCrash | 12 | 166 | 4 | True |
| [witness-accept-without-ack](evidence/20261128T081241027198Z/witness-accept-without-ack/tlc.txt) | NoAcceptedWithoutAck | 12 | 720 | 6 | True |
| [witness-ack-before-fsync-crash](evidence/20261128T081241027198Z/witness-ack-before-fsync-crash/tlc.txt) | NoAckBeforeFsyncCrash | 12 | 1626 | 7 | True |
| [witness-staged-success-crash](evidence/20261128T081241027198Z/witness-staged-success-crash/tlc.txt) | NoStagedCrash | 12 | 3288 | 8 | True |
| [witness-durable-sent-recovery](evidence/20261128T081241027198Z/witness-durable-sent-recovery/tlc.txt) | NoDurableRecovery | 12 | 10330 | 10 | True |
| [witness-success-write-error-still-sent](evidence/20261128T081241027198Z/witness-success-write-error-still-sent/tlc.txt) | NoWriteErrorSent | 12 | 3196 | 8 | True |
| [witness-explicit-not-sent-retry](evidence/20261128T081241027198Z/witness-explicit-not-sent-retry/tlc.txt) | NoExplicitRetry | 12 | 1968 | 7 | True |
| [witness-failed-restart-unknown](evidence/20261128T081241027198Z/witness-failed-restart-unknown/tlc.txt) | NoFailedThenRestartUnknown | 12 | 883 | 6 | True |
| [witness-intent-read-error](evidence/20261128T081241027198Z/witness-intent-read-error/tlc.txt) | NoIntentReadError | 12 | 42 | 3 | True |
| [witness-missing-never-submitted](evidence/20261128T081241027198Z/witness-missing-never-submitted/tlc.txt) | NoMissingBeforeBarrier | 12 | 6 | 2 | True |
| [witness-202-before-steam](evidence/20261128T081241027198Z/witness-202-before-steam/tlc.txt) | No202BeforeSteam | 12 | 31 | 3 | True |
| [witness-reply-lost-before-accept](evidence/20261128T081241027198Z/witness-reply-lost-before-accept/tlc.txt) | NoLostBeforeAccept | 12 | 752 | 6 | True |
| [witness-reply-lost-after-accept](evidence/20261128T081241027198Z/witness-reply-lost-after-accept/tlc.txt) | NoLostAfterAccept | 12 | 1570 | 7 | True |
| [witness-cas-both-prechecked](evidence/20261128T081241027198Z/witness-cas-both-prechecked/tlc.txt) | NoBothPrechecked | 12 | 9 | 3 | True |
| [witness-cas-one-winner](evidence/20261128T081241027198Z/witness-cas-one-winner/tlc.txt) | NoContendedWinner | 12 | 99 | 5 | True |
| [witness-cas-idempotent-double-click](evidence/20261128T081241027198Z/witness-cas-idempotent-double-click/tlc.txt) | NoIdempotentDoubleClick | 12 | 63 | 5 | True |
| [witness-ui-recovered-clear-paused](evidence/20261128T081241027198Z/witness-ui-recovered-clear-paused/tlc.txt) | NoRecoveredClear | 12 | 183 | 6 | True |
| [witness-ui-normal-segment-continuation](evidence/20261128T081241027198Z/witness-ui-normal-segment-continuation/tlc.txt) | NoNormalContinuation | 12 | 244 | 6 | True |
| [witness-ui-explicit-segment-continuation](evidence/20261128T081241027198Z/witness-ui-explicit-segment-continuation/tlc.txt) | NoExplicitContinuation | 12 | 405 | 8 | True |
| [legacy-502-lost-original-result](evidence/20261128T081241027198Z/legacy-502-lost-original-result/tlc.txt) | NoLegacyLostResult | 12 | 696 | 9 | True |
| [legacy-repost-duplicates](evidence/20261128T081241027198Z/legacy-repost-duplicates/tlc.txt) | NoLegacyDuplicate | 12 | 1143 | 10 | True |
| [mutation-call-before-intent](evidence/20261128T081241027198Z/mutation-call-before-intent/tlc.txt) | IntentBarrier | 12 | 17 | 3 | True |
| [mutation-post-replays-existing-id](evidence/20261128T081241027198Z/mutation-post-replays-existing-id/tlc.txt) | ReplayAtMostOnce | 12 | 243 | 5 | True |
| [mutation-unknown-retry](evidence/20261128T081241027198Z/mutation-unknown-retry/tlc.txt) | RetryJustified | 12 | 260 | 5 | True |
| [mutation-unknown-retry-duplicates](evidence/20261128T081241027198Z/mutation-unknown-retry-duplicates/tlc.txt) | NoImplicitDuplicate | 12 | 3752 | 8 | True |
| [mutation-retry-ignores-version](evidence/20261128T081241027198Z/mutation-retry-ignores-version/tlc.txt) | RetryJustified | 12 | 275 | 5 | True |
| [mutation-restore-execution](evidence/20261128T081241027198Z/mutation-restore-execution/tlc.txt) | NoExecutionRecovery | 12 | 166 | 4 | True |
| [mutation-restore-failed](evidence/20261128T081241027198Z/mutation-restore-failed/tlc.txt) | NoFailedRecovery | 12 | 166 | 4 | True |
| [mutation-success-write-error-failed](evidence/20261128T081241027198Z/mutation-success-write-error-failed/tlc.txt) | FailureSound | 12 | 1539 | 7 | True |
| [mutation-success-before-fsync](evidence/20261128T081241027198Z/mutation-success-before-fsync/tlc.txt) | DurableSound | 12 | 627 | 6 | True |
| [mutation-success-without-ack](evidence/20261128T081241027198Z/mutation-success-without-ack/tlc.txt) | SuccessSound | 12 | 295 | 5 | True |
| [mutation-success-wrong-item](evidence/20261128T081241027198Z/mutation-success-wrong-item/tlc.txt) | SuccessSound | 12 | 1538 | 7 | True |
| [mutation-rewrite-readonly-intent](evidence/20261128T081241027198Z/mutation-rewrite-readonly-intent/tlc.txt) | ReadonlyIntent | 12 | 33 | 3 | True |
| [mutation-retry-read-error-open](evidence/20261128T081241027198Z/mutation-retry-read-error-open/tlc.txt) | FailClosed | 12 | 276 | 5 | True |
| [mutation-intent-read-error-open](evidence/20261128T081241027198Z/mutation-intent-read-error-open/tlc.txt) | FailClosed | 12 | 2 | 2 | True |
| [mutation-intent-write-error-open](evidence/20261128T081241027198Z/mutation-intent-write-error-open/tlc.txt) | FailClosed | 12 | 2 | 2 | True |
| [mutation-get-read-error-missing](evidence/20261128T081241027198Z/mutation-get-read-error-missing/tlc.txt) | FailClosed | 12 | 13 | 2 | True |
| [mutation-user-isolation](evidence/20261128T081241027198Z/mutation-user-isolation/tlc.txt) | Isolation | 12 | 32 | 3 | True |
| [mutation-session-isolation](evidence/20261128T081241027198Z/mutation-session-isolation/tlc.txt) | Isolation | 12 | 32 | 3 | True |
| [mutation-account-isolation](evidence/20261128T081241027198Z/mutation-account-isolation/tlc.txt) | Isolation | 12 | 32 | 3 | True |
| [mutation-peer-isolation](evidence/20261128T081241027198Z/mutation-peer-isolation/tlc.txt) | Isolation | 12 | 32 | 3 | True |
| [mutation-raw-text-binding](evidence/20261128T081241027198Z/mutation-raw-text-binding/tlc.txt) | Isolation | 12 | 30 | 3 | True |
| [mutation-digest-binding](evidence/20261128T081241027198Z/mutation-digest-binding/tlc.txt) | Isolation | 12 | 30 | 3 | True |
| [mutation-previous-id-binding](evidence/20261128T081241027198Z/mutation-previous-id-binding/tlc.txt) | Isolation | 12 | 30 | 3 | True |
| [mutation-id-format](evidence/20261128T081241027198Z/mutation-id-format/tlc.txt) | Isolation | 12 | 2 | 2 | True |
| [mutation-authentication](evidence/20261128T081241027198Z/mutation-authentication/tlc.txt) | Isolation | 12 | 2 | 2 | True |
| [mutation-account-grant](evidence/20261128T081241027198Z/mutation-account-grant/tlc.txt) | Isolation | 12 | 2 | 2 | True |
| [mutation-peer-grant](evidence/20261128T081241027198Z/mutation-peer-grant/tlc.txt) | Isolation | 12 | 2 | 2 | True |
| [mutation-current-revocation](evidence/20261128T081241027198Z/mutation-current-revocation/tlc.txt) | Isolation | 12 | 70 | 3 | True |
| [mutation-replacement-without-cas](evidence/20261128T081241027198Z/mutation-replacement-without-cas/tlc.txt) | CASUnique | 12 | 69 | 5 | True |
| [mutation-replacement-split-transaction](evidence/20261128T081241027198Z/mutation-replacement-split-transaction/tlc.txt) | AtomicLink | 12 | 7 | 3 | True |
| [mutation-replacement-read-error](evidence/20261128T081241027198Z/mutation-replacement-read-error/tlc.txt) | ReadFailClosed | 12 | 42 | 4 | True |
| [mutation-replacement-binding](evidence/20261128T081241027198Z/mutation-replacement-binding/tlc.txt) | ParentBinding | 12 | 8 | 3 | True |
| [mutation-replacement-parent-not-unknown](evidence/20261128T081241027198Z/mutation-replacement-parent-not-unknown/tlc.txt) | UnknownParentOnly | 12 | 40 | 4 | True |
| [mutation-ui-same-body-history](evidence/20261128T081241027198Z/mutation-ui-same-body-history/tlc.txt) | ClearOnlyProvenSent | 12 | 60 | 4 | True |
| [mutation-ui-binding](evidence/20261128T081241027198Z/mutation-ui-binding/tlc.txt) | UIBinding | 12 | 117 | 5 | True |
| [mutation-ui-context](evidence/20261128T081241027198Z/mutation-ui-context/tlc.txt) | UIBinding | 12 | 245 | 6 | True |
| [mutation-ui-numeric-version](evidence/20261128T081241027198Z/mutation-ui-numeric-version/tlc.txt) | temporal | 13 | 2 | 2 | True |
| [mutation-ui-terminal-downgrade](evidence/20261128T081241027198Z/mutation-ui-terminal-downgrade/tlc.txt) | TerminalStable | 12 | 267 | 7 | True |
| [mutation-ui-automatic-repost](evidence/20261128T081241027198Z/mutation-ui-automatic-repost/tlc.txt) | NoAutomaticReplay | 12 | 60 | 4 | True |
| [mutation-ui-next-segment-unknown](evidence/20261128T081241027198Z/mutation-ui-next-segment-unknown/tlc.txt) | SequenceSafety | 12 | 60 | 4 | True |
| [mutation-ui-ignores-unknown-status](evidence/20261128T081241027198Z/mutation-ui-ignores-unknown-status/tlc.txt) | UnknownPauses | 12 | 60 | 4 | True |
| [mutation-ui-next-segment-context](evidence/20261128T081241027198Z/mutation-ui-next-segment-context/tlc.txt) | ContextPause | 12 | 327 | 7 | True |
| [mutation-ui-background-resume-after-get](evidence/20261128T081241027198Z/mutation-ui-background-resume-after-get/tlc.txt) | NoBackgroundResume | 12 | 266 | 7 | True |

Witnesses and legacy cases intentionally violate their named negated invariant. Every invariant counterexample must have at least two states; only the exact named invariant and exit 12 count. Temporal mutations require exit 13 and the sole property. Parse errors, timeouts, unrelated violations and empty traces never count as success.

Bounds, protocol decisions, implementation handoff and limits are in [README.md](README.md). The complete two-ID cross-product has a smaller action set than the one-ID fault matrix; the CAS model permits two candidate requests but at most one committed child in the fixed protocol. Recovery liveness assumes stable original context, authentic readable sent results and fair GET/apply; unknown is allowed forever. No product files were used as model inputs.

| Input | SHA-256 |
| --- | --- |
| `TextSendOperations.tla` | `999ae1be0e6302a8e8049e401728e341fb6988a47e93d863e650dd1607f80f9b` |
| `ReplacementCAS.tla` | `94ad4d1f1ed8edbeb449a7b21d77f5bfe87b36243da5dd34ef61c8c40754350e` |
| `TextSendUI.tla` | `5d15de0618b037c99e7064f7b3dcdf0dce8d76883ee8ca37ed276ab1a6c19d96` |
| `cases.json` | `2a6f4a547b85bc1499282440e083b360545013b7f0e1a49886d19a0039c5dac0` |
| `check.py` | `1573ebff66a7f5dd495479da80e66edc72ad68c1be50145992d2fb9e71d7b9ef` |
| `README.md` | `ab94751edcd2a10c3cacafd3db5f88739084139c832afaf662c280c5a6bd3dd3` |
