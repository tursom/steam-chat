# Send receipts — TLC results

Overall: **all cases matched expectations**. This checks the independent protocol model; implementation tests and source mapping are described separately in README.md.

Evidence: [20261128T020954323116Z](evidence/20261128T020954323116Z/manifest.json).

Baseline HEAD: `064ae8c5df38a7d9c381e1aac30c84a826a1f4dd`; input hashes identify the actual model.
TLC jar SHA-256: `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.
Each run: 1 worker, seed=1, fp=0, 512 MiB heap; safety is exhaustive BFS, recovery includes temporal checking with explicit weak fairness.

| Case | Expected | Exit | Distinct states | Trace states | Matched |
| --- | --- | ---: | ---: | ---: | --- |
| [fixed-safety](evidence/20261128T020954323116Z/fixed-safety/tlc.txt) | pass | 0 | 1808 | 0 | True |
| [fixed-durable-recovery](evidence/20261128T020954323116Z/fixed-durable-recovery/tlc.txt) | pass | 0 | 8 | 0 | True |
| [legacy-lost-success](evidence/20261128T020954323116Z/legacy-lost-success/tlc.txt) | NoLegacyLostSuccess | 12 | 297 | 7 | True |
| [legacy-crash-lost-success](evidence/20261128T020954323116Z/legacy-crash-lost-success/tlc.txt) | NoLegacyCrashLoss | 12 | 603 | 9 | True |
| [legacy-gc-lost-success](evidence/20261128T020954323116Z/legacy-gc-lost-success/tlc.txt) | NoLegacyGCLoss | 12 | 297 | 7 | True |
| [reachable-fixed-recovery](evidence/20261128T020954323116Z/reachable-fixed-recovery/tlc.txt) | NoRecoveredSuccess | 12 | 871 | 10 | True |
| [reachable-fixed-crash-recovery](evidence/20261128T020954323116Z/reachable-fixed-crash-recovery/tlc.txt) | NoRecoveredAfterCrash | 12 | 1375 | 12 | True |
| [reachable-fixed-gc-recovery](evidence/20261128T020954323116Z/reachable-fixed-gc-recovery/tlc.txt) | NoRecoveredAfterGC | 12 | 871 | 10 | True |
| [reachable-commit-without-ack](evidence/20261128T020954323116Z/reachable-commit-without-ack/tlc.txt) | NoUnackedDeliveryLoss | 12 | 282 | 7 | True |
| [reachable-ack-before-fsync](evidence/20261128T020954323116Z/reachable-ack-before-fsync/tlc.txt) | NoAckBeforeFsyncLoss | 12 | 304 | 7 | True |
| [reachable-staged-crash-before-fsync](evidence/20261128T020954323116Z/reachable-staged-crash-before-fsync/tlc.txt) | NoStagedCrashLoss | 12 | 940 | 10 | True |
| [reachable-missing-receipt-duplicate](evidence/20261128T020954323116Z/reachable-missing-receipt-duplicate/tlc.txt) | NoMissingReceiptDuplicate | 12 | 286 | 7 | True |
| [reachable-read-error](evidence/20261128T020954323116Z/reachable-read-error/tlc.txt) | NoReadError | 12 | 15 | 3 | True |
| [reachable-write-failure-unknown](evidence/20261128T020954323116Z/reachable-write-failure-unknown/tlc.txt) | NoWriteFailureUnknown | 12 | 652 | 9 | True |
| [mutation-claim-before-fsync](evidence/20261128T020954323116Z/mutation-claim-before-fsync/tlc.txt) | DurabilityClaimSound | 12 | 169 | 6 | True |
| [mutation-persist-queue](evidence/20261128T020954323116Z/mutation-persist-queue/tlc.txt) | NoQueueOnDisk | 12 | 3 | 2 | True |
| [mutation-persist-unknown](evidence/20261128T020954323116Z/mutation-persist-unknown/tlc.txt) | NoQueueOnDisk | 12 | 79 | 5 | True |
| [mutation-restore-queue](evidence/20261128T020954323116Z/mutation-restore-queue/tlc.txt) | NoExecutableRecovery | 12 | 853 | 10 | True |
| [mutation-write-failure-retry](evidence/20261128T020954323116Z/mutation-write-failure-retry/tlc.txt) | NoAutomaticWriteRetry | 12 | 445 | 8 | True |
| [mutation-read-error-as-missing](evidence/20261128T020954323116Z/mutation-read-error-as-missing/tlc.txt) | ReadErrorsDistinct | 12 | 15 | 3 | True |
| [mutation-read-error-replay](evidence/20261128T020954323116Z/mutation-read-error-replay/tlc.txt) | NoExecutionOnReadError | 12 | 24 | 3 | True |
| [mutation-skip-user](evidence/20261128T020954323116Z/mutation-skip-user/tlc.txt) | OwnerIsolation | 12 | 710 | 9 | True |
| [mutation-skip-session](evidence/20261128T020954323116Z/mutation-skip-session/tlc.txt) | OwnerIsolation | 12 | 710 | 9 | True |
| [mutation-skip-account](evidence/20261128T020954323116Z/mutation-skip-account/tlc.txt) | OwnerIsolation | 12 | 709 | 9 | True |
| [mutation-skip-grant](evidence/20261128T020954323116Z/mutation-skip-grant/tlc.txt) | OwnerIsolation | 12 | 646 | 9 | True |
| [mutation-skip-peer-grant](evidence/20261128T020954323116Z/mutation-skip-peer-grant/tlc.txt) | OwnerIsolation | 12 | 710 | 9 | True |
| [mutation-skip-id](evidence/20261128T020954323116Z/mutation-skip-id/tlc.txt) | ResponseBinding | 12 | 638 | 9 | True |
| [mutation-wrong-item](evidence/20261128T020954323116Z/mutation-wrong-item/tlc.txt) | ReceiptSound | 12 | 288 | 7 | True |
| [mutation-wrong-peer](evidence/20261128T020954323116Z/mutation-wrong-peer/tlc.txt) | ReceiptSound | 12 | 288 | 7 | True |
| [mutation-ignore-replay-peer](evidence/20261128T020954323116Z/mutation-ignore-replay-peer/tlc.txt) | ResponseBinding | 12 | 641 | 9 | True |
| [mutation-bypass-upload](evidence/20261128T020954323116Z/mutation-bypass-upload/tlc.txt) | NoReplayWithReceipt | 12 | 931 | 9 | True |
| [mutation-bypass-prepare](evidence/20261128T020954323116Z/mutation-bypass-prepare/tlc.txt) | NoReplayWithReceipt | 12 | 931 | 9 | True |
| [mutation-bypass-start](evidence/20261128T020954323116Z/mutation-bypass-start/tlc.txt) | NoReplayWithReceipt | 12 | 931 | 9 | True |
| [mutation-bypass-retry](evidence/20261128T020954323116Z/mutation-bypass-retry/tlc.txt) | NoReplayWithReceipt | 12 | 931 | 9 | True |
| [mutation-bypass-replacement](evidence/20261128T020954323116Z/mutation-bypass-replacement/tlc.txt) | NoReplayWithReceipt | 12 | 931 | 9 | True |
| [mutation-content-guess](evidence/20261128T020954323116Z/mutation-content-guess/tlc.txt) | NoContentInference | 12 | 7 | 2 | True |
| [mutation-numeric-ui-version](evidence/20261128T020954323116Z/mutation-numeric-ui-version/tlc.txt) | temporal | 13 | 4 | 4 | True |
| [mutation-downgrade-terminal](evidence/20261128T020954323116Z/mutation-downgrade-terminal/tlc.txt) | UITerminalStable | 12 | 1141 | 11 | True |
| [mutation-skip-ui-context](evidence/20261128T020954323116Z/mutation-skip-ui-context/tlc.txt) | UIContextIsolation | 12 | 1143 | 11 | True |

The legacy/witness cases deliberately violate their named negated invariant. Mutation cases must fail the specific invariant or sole temporal property; a parser error, timeout or unrelated failure is never accepted.

Recovery starts after fsync and loss, with the original owner/session/account, current authorization, working disk/network, active fair polling/apply and no new crashes/context changes. An old UI operation version of 9 must accept a terminal receipt with version 1. No guarantee covers the pre-fsync crash window, new-ID resends, arbitrary crashes or backfilling receipts for old screenshots.

See [README.md](README.md) for protocol choices, abstraction limits and trace guide.

| Input | SHA-256 |
| --- | --- |
| `SendReceipts.tla` | `f10cd9f1ae7c33001ff0dc8c153855aee7834787b4052d010a57962bb2d675b1` |
| `Safety.cfg` | `9afa5b85c61ad78c7b53cb1e2724680e0184985e6b22754e446f1e0847b42b71` |
| `Recovery.cfg` | `7bf68a483e31318d53d2487a511e5bee5eaa7ca5c062c085e631e3c305db7ace` |
| `cases.json` | `f4a4ff2a63a2826b49a3143200c63ad7ab0ce6c1fe003452f01134d564cecc26` |
| `check.py` | `e17d40a09f497c4b110bcd3f6a146096d293511fea7add3b44afce537d63048a` |
| `README.md` | `9e190cf33cbaa7d452aa7e846575ada8d90f8157a09986c3fd4a9495d2e03581` |
