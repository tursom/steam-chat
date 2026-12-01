# TLC results

All expectations matched: **True**. Input hashes unchanged: **True**.

Evidence: [20261130T121201989227Z](evidence/20261130T121201989227Z/manifest.json).

| Case | Expected | Exit | Distinct states | Trace states | Seconds | Matched |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [small-text-safety](evidence/20261130T121201989227Z/small-text-safety/tlc.txt) | pass | 0 | 397 | 0 | 0.76 | True |
| [small-text-liveness](evidence/20261130T121201989227Z/small-text-liveness/tlc.txt) | pass | 0 | 397 | 0 | 0.81 | True |
| [small-shell-safety](evidence/20261130T121201989227Z/small-shell-safety/tlc.txt) | pass | 0 | 5368 | 0 | 1.08 | True |
| [small-shell-liveness](evidence/20261130T121201989227Z/small-shell-liveness/tlc.txt) | pass | 0 | 5,368 | 0 | 1.62 | True |
| [text-fault-safety](evidence/20261130T121201989227Z/text-fault-safety/tlc.txt) | pass | 0 | 154156 | 0 | 3.05 | True |
| [caps-safety](evidence/20261130T121201989227Z/caps-safety/tlc.txt) | pass | 0 | 188 | 0 | 0.76 | True |
| [shell-fault-safety](evidence/20261130T121201989227Z/shell-fault-safety/tlc.txt) | pass | 0 | 26800 | 0 | 1.33 | True |
| [witness-lost-post-missing-same-id-sent](evidence/20261130T121201989227Z/witness-lost-post-missing-same-id-sent/tlc.txt) | WLostPost | 12 | 229 | 11 | 0.7 | True |
| [witness-lost-reply-get-only](evidence/20261130T121201989227Z/witness-lost-reply-get-only/tlc.txt) | WLostReply | 12 | 153 | 9 | 0.66 | True |
| [witness-early-missing-concurrent](evidence/20261130T121201989227Z/witness-early-missing-concurrent/tlc.txt) | WEarlyMissing | 12 | 324 | 12 | 0.7 | True |
| [witness-deadline-background-get-sent](evidence/20261130T121201989227Z/witness-deadline-background-get-sent/tlc.txt) | WStoppedPoll | 12 | 10933 | 9 | 0.87 | True |
| [witness-recovered-unknown-stop](evidence/20261130T121201989227Z/witness-recovered-unknown-stop/tlc.txt) | WUnknownStop | 12 | 6075 | 8 | 0.82 | True |
| [witness-old-text-capability](evidence/20261130T121201989227Z/witness-old-text-capability/tlc.txt) | WOldCapability | 12 | 17 | 3 | 0.65 | True |
| [witness-legacy-full-refresh](evidence/20261130T121201989227Z/witness-legacy-full-refresh/tlc.txt) | WLegacy | 12 | 64 | 4 | 0.65 | True |
| [witness-partial-preserves-true](evidence/20261130T121201989227Z/witness-partial-preserves-true/tlc.txt) | WPartialTrue | 12 | 72 | 4 | 0.68 | True |
| [witness-uninterrupted-longtext-continues](evidence/20261130T121201989227Z/witness-uninterrupted-longtext-continues/tlc.txt) | WClearContinuation | 12 | 107 | 8 | 0.67 | True |
| [witness-worker-activation-preserves-busy-page](evidence/20261130T121201989227Z/witness-worker-activation-preserves-busy-page/tlc.txt) | WBusyActivation | 12 | 1227 | 6 | 0.71 | True |
| [witness-next-navigation-new-build](evidence/20261130T121201989227Z/witness-next-navigation-new-build/tlc.txt) | WNewNavigation | 12 | 3366 | 11 | 0.8 | True |
| [witness-partial-newest-complete-fallback](evidence/20261130T121201989227Z/witness-partial-newest-complete-fallback/tlc.txt) | WPartialFallback | 12 | 6824 | 9 | 0.87 | True |
| [witness-partial-install-keeps-old-worker](evidence/20261130T121201989227Z/witness-partial-install-keeps-old-worker/tlc.txt) | WPartialInstall | 12 | 235 | 3 | 0.69 | True |
| [witness-old-hashed-assets-retained](evidence/20261130T121201989227Z/witness-old-hashed-assets-retained/tlc.txt) | WOldAssets | 12 | 1357 | 7 | 0.75 | True |
| [witness-safe-auto-reload](evidence/20261130T121201989227Z/witness-safe-auto-reload/tlc.txt) | WSafeReload | 12 | 1687 | 9 | 0.77 | True |
| [mutation-db-error-is-missing](evidence/20261130T121201989227Z/mutation-db-error-is-missing/tlc.txt) | MissingAuthority | 12 | 26 | 3 | 0.65 | True |
| [mutation-reopen-id](evidence/20261130T121201989227Z/mutation-reopen-id/tlc.txt) | SameIdentity | 12 | 39 | 5 | 0.69 | True |
| [mutation-reopen-id-duplicates](evidence/20261130T121201989227Z/mutation-reopen-id-duplicates/tlc.txt) | AtMostOnce | 12 | 369 | 11 | 0.71 | True |
| [mutation-unknown-repost](evidence/20261130T121201989227Z/mutation-unknown-repost/tlc.txt) | SafeWrite | 12 | 7443 | 8 | 0.84 | True |
| [mutation-active-repost](evidence/20261130T121201989227Z/mutation-active-repost/tlc.txt) | SafeWrite | 12 | 104 | 7 | 0.68 | True |
| [mutation-raw-changed](evidence/20261130T121201989227Z/mutation-raw-changed/tlc.txt) | SameIdentity | 12 | 39 | 5 | 0.66 | True |
| [mutation-context-at-write](evidence/20261130T121201989227Z/mutation-context-at-write/tlc.txt) | SafeWrite | 12 | 1376 | 6 | 0.7 | True |
| [mutation-write-budget](evidence/20261130T121201989227Z/mutation-write-budget/tlc.txt) | BudgetBound | 12 | 10514 | 9 | 0.86 | True |
| [mutation-write-after-deadline](evidence/20261130T121201989227Z/mutation-write-after-deadline/tlc.txt) | SafeWrite | 12 | 1410 | 6 | 0.77 | True |
| [mutation-partial-false-legacy](evidence/20261130T121201989227Z/mutation-partial-false-legacy/tlc.txt) | LegacyFresh | 12 | 61 | 4 | 0.66 | True |
| [mutation-partial-erases-supported-true](evidence/20261130T121201989227Z/mutation-partial-erases-supported-true/tlc.txt) | StickyCapability | 12 | 69 | 4 | 0.69 | True |
| [mutation-refresh-error-legacy](evidence/20261130T121201989227Z/mutation-refresh-error-legacy/tlc.txt) | LegacyFresh | 12 | 63 | 4 | 0.7 | True |
| [mutation-history-echo-success](evidence/20261130T121201989227Z/mutation-history-echo-success/tlc.txt) | ConfirmedSent | 12 | 35 | 3 | 0.7 | True |
| [mutation-background-longtext-continue](evidence/20261130T121201989227Z/mutation-background-longtext-continue/tlc.txt) | BatchContinuation | 12 | 427 | 12 | 0.72 | True |
| [mutation-upgrade-reload-loses-draft](evidence/20261130T121201989227Z/mutation-upgrade-reload-loses-draft/tlc.txt) | NoDraftLoss | 12 | 1163 | 6 | 0.74 | True |
| [mutation-stale-page-safe](evidence/20261130T121201989227Z/mutation-stale-page-safe/tlc.txt) | SafeReload | 12 | 6319 | 9 | 0.9 | True |
| [mutation-cache-private-api](evidence/20261130T121201989227Z/mutation-cache-private-api/tlc.txt) | NoApiCache | 12 | 22 | 2 | 0.72 | True |
| [mutation-mix-builds](evidence/20261130T121201989227Z/mutation-mix-builds/tlc.txt) | NoMixedBuild | 12 | 5056 | 8 | 0.89 | True |
| [mutation-delete-old-cache](evidence/20261130T121201989227Z/mutation-delete-old-cache/tlc.txt) | OldHashIdentity | 12 | 1249 | 7 | 0.77 | True |
| [mutation-old-hash-served-new](evidence/20261130T121201989227Z/mutation-old-hash-served-new/tlc.txt) | OldHashIdentity | 12 | 1249 | 7 | 0.79 | True |
| [mutation-activate-before-complete](evidence/20261130T121201989227Z/mutation-activate-before-complete/tlc.txt) | CompleteBeforeActivate | 12 | 427 | 4 | 0.71 | True |
| [boundary-finite-loss-no-global-liveness](evidence/20261130T121201989227Z/boundary-finite-loss-no-global-liveness/tlc.txt) | EventuallySent | 13 | 43 | 9 | 0.76 | True |
| [witness-refresh-error-stays-blocked](evidence/20261130T121201989227Z/witness-refresh-error-stays-blocked/tlc.txt) | WRefreshBlocked | 12 | 26 | 3 | 0.72 | True |
| [mutation-cache-private-auth](evidence/20261130T121201989227Z/mutation-cache-private-auth/tlc.txt) | NoAuthCache | 12 | 21 | 2 | 0.7 | True |
| [mutation-cache-private-user-image](evidence/20261130T121201989227Z/mutation-cache-private-user-image/tlc.txt) | NoUserImageCache | 12 | 23 | 2 | 0.7 | True |
| [witness-every-legacy-attempt-refreshes](evidence/20261130T121201989227Z/witness-every-legacy-attempt-refreshes/tlc.txt) | WTwoLegacyRefresh | 12 | 160 | 7 | 0.76 | True |
| [witness-context-change-at-post-stops](evidence/20261130T121201989227Z/witness-context-change-at-post-stops/tlc.txt) | WContextStops | 12 | 1388 | 6 | 0.77 | True |
| [witness-live-unknown-stops-writes](evidence/20261130T121201989227Z/witness-live-unknown-stops-writes/tlc.txt) | WLiveUnknownStop | 12 | 6071 | 8 | 0.87 | True |
| [boundary-busy-page-no-unconditional-reload](evidence/20261130T121201989227Z/boundary-busy-page-no-unconditional-reload/tlc.txt) | EventuallySafeReload | 13 | 232 | 16 | 0.84 | True |
| [text-budget-two-fault-safety](evidence/20261130T121201989227Z/text-budget-two-fault-safety/tlc.txt) | pass | 0 | 409176 | 0 | 6.75 | True |
| [text-budget-two-conditional-liveness](evidence/20261130T121201989227Z/text-budget-two-conditional-liveness/tlc.txt) | pass | 0 | 789 | 0 | 0.85 | True |
| [witness-same-invocation-recovery-continues](evidence/20261130T121201989227Z/witness-same-invocation-recovery-continues/tlc.txt) | WRecoveryContinuation | 12 | 309 | 12 | 0.7 | True |
| [mutation-db-error-triggers-post](evidence/20261130T121201989227Z/mutation-db-error-triggers-post/tlc.txt) | SafeWrite | 12 | 573 | 5 | 0.7 | True |

Bounded checks, not an unbounded or implementation proof. See README for assumptions.
