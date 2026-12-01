# TLC results

All expectations matched: **False**. Input hashes unchanged: **True**.

Evidence: [20261130T120544589216Z](evidence/20261130T120544589216Z/manifest.json).

| Case | Expected | Exit | Distinct states | Trace states | Seconds | Matched |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [small-text-safety](evidence/20261130T120544589216Z/small-text-safety/tlc.txt) | pass | 0 | 393 | 0 | 0.78 | True |
| [small-text-liveness](evidence/20261130T120544589216Z/small-text-liveness/tlc.txt) | pass | 0 | 393 | 0 | 0.81 | True |
| [small-shell-safety](evidence/20261130T120544589216Z/small-shell-safety/tlc.txt) | pass | 0 | 5368 | 0 | 1.06 | True |
| [small-shell-liveness](evidence/20261130T120544589216Z/small-shell-liveness/tlc.txt) | pass | 0 | 5,368 | 0 | 1.65 | True |
| [text-fault-safety](evidence/20261130T120544589216Z/text-fault-safety/tlc.txt) | pass | 0 | 147130 | 0 | 2.91 | True |
| [caps-safety](evidence/20261130T120544589216Z/caps-safety/tlc.txt) | pass | 0 | 124 | 0 | 0.69 | True |
| [shell-fault-safety](evidence/20261130T120544589216Z/shell-fault-safety/tlc.txt) | pass | 0 | 26800 | 0 | 1.31 | True |
| [witness-lost-post-missing-same-id-sent](evidence/20261130T120544589216Z/witness-lost-post-missing-same-id-sent/tlc.txt) | WLostPost | 12 | 226 | 11 | 1.05 | True |
| [witness-lost-reply-get-only](evidence/20261130T120544589216Z/witness-lost-reply-get-only/tlc.txt) | WLostReply | 12 | 152 | 9 | 1.81 | True |
| [witness-early-missing-concurrent](evidence/20261130T120544589216Z/witness-early-missing-concurrent/tlc.txt) | WEarlyMissing | 12 | 320 | 12 | 1.59 | True |
| [witness-deadline-background-get-sent](evidence/20261130T120544589216Z/witness-deadline-background-get-sent/tlc.txt) | WStoppedPoll | 12 | 10644 | 9 | 1.12 | True |
| [witness-recovered-unknown-stop](evidence/20261130T120544589216Z/witness-recovered-unknown-stop/tlc.txt) | WUnknownStop | 12 | 5936 | 8 | 1.27 | False |
| [witness-old-text-capability](evidence/20261130T120544589216Z/witness-old-text-capability/tlc.txt) | WOldCapability | 12 | 17 | 3 | 1.17 | True |
| [witness-legacy-full-refresh](evidence/20261130T120544589216Z/witness-legacy-full-refresh/tlc.txt) | WLegacy | 12 | 64 | 4 | 0.94 | True |
| [witness-partial-preserves-true](evidence/20261130T120544589216Z/witness-partial-preserves-true/tlc.txt) | WPartialTrue | 12 | 69 | 4 | 0.91 | False |
| [witness-uninterrupted-longtext-continues](evidence/20261130T120544589216Z/witness-uninterrupted-longtext-continues/tlc.txt) | WClearContinuation | 12 | 107 | 8 | 0.82 | True |
| [witness-worker-activation-preserves-busy-page](evidence/20261130T120544589216Z/witness-worker-activation-preserves-busy-page/tlc.txt) | WBusyActivation | 12 | 1227 | 6 | 0.85 | True |
| [witness-next-navigation-new-build](evidence/20261130T120544589216Z/witness-next-navigation-new-build/tlc.txt) | WNewNavigation | 12 | 3366 | 11 | 0.89 | True |
| [witness-partial-newest-complete-fallback](evidence/20261130T120544589216Z/witness-partial-newest-complete-fallback/tlc.txt) | WPartialFallback | 12 | 6824 | 9 | 0.92 | True |
| [witness-partial-install-keeps-old-worker](evidence/20261130T120544589216Z/witness-partial-install-keeps-old-worker/tlc.txt) | WPartialInstall | 12 | 235 | 3 | 0.73 | True |
| [witness-old-hashed-assets-retained](evidence/20261130T120544589216Z/witness-old-hashed-assets-retained/tlc.txt) | WOldAssets | 12 | 1357 | 7 | 0.77 | True |
| [witness-safe-auto-reload](evidence/20261130T120544589216Z/witness-safe-auto-reload/tlc.txt) | WSafeReload | 12 | 1687 | 9 | 0.78 | True |
| [mutation-db-error-is-missing](evidence/20261130T120544589216Z/mutation-db-error-is-missing/tlc.txt) | MissingAuthority | 12 | 26 | 3 | 0.67 | True |
| [mutation-reopen-id](evidence/20261130T120544589216Z/mutation-reopen-id/tlc.txt) | SameIdentity | 12 | 39 | 5 | 0.7 | True |
| [mutation-reopen-id-duplicates](evidence/20261130T120544589216Z/mutation-reopen-id-duplicates/tlc.txt) | AtMostOnce | 12 | 362 | 11 | 0.77 | False |
| [mutation-unknown-repost](evidence/20261130T120544589216Z/mutation-unknown-repost/tlc.txt) | SafeWrite | 12 | 7275 | 8 | 0.85 | True |
| [mutation-active-repost](evidence/20261130T120544589216Z/mutation-active-repost/tlc.txt) | SafeWrite | 12 | 104 | 7 | 0.7 | True |
| [mutation-raw-changed](evidence/20261130T120544589216Z/mutation-raw-changed/tlc.txt) | SameIdentity | 12 | 39 | 5 | 0.67 | True |
| [mutation-context-at-write](evidence/20261130T120544589216Z/mutation-context-at-write/tlc.txt) | SafeWrite | 12 | 1363 | 6 | 0.75 | True |
| [mutation-write-budget](evidence/20261130T120544589216Z/mutation-write-budget/tlc.txt) | BudgetBound | 12 | 10269 | 9 | 0.98 | True |
| [mutation-write-after-deadline](evidence/20261130T120544589216Z/mutation-write-after-deadline/tlc.txt) | SafeWrite | 12 | 1397 | 6 | 0.76 | True |
| [mutation-partial-false-legacy](evidence/20261130T120544589216Z/mutation-partial-false-legacy/tlc.txt) | LegacyFresh | 12 | 61 | 4 | 0.73 | True |
| [mutation-partial-erases-supported-true](evidence/20261130T120544589216Z/mutation-partial-erases-supported-true/tlc.txt) | StickyCapability | 12 | 71 | 4 | 0.75 | True |
| [mutation-refresh-error-legacy](evidence/20261130T120544589216Z/mutation-refresh-error-legacy/tlc.txt) | LegacyFresh | 12 | 63 | 4 | 0.73 | True |
| [mutation-history-echo-success](evidence/20261130T120544589216Z/mutation-history-echo-success/tlc.txt) | ConfirmedSent | 12 | 35 | 3 | 0.7 | True |
| [mutation-background-longtext-continue](evidence/20261130T120544589216Z/mutation-background-longtext-continue/tlc.txt) | BatchContinuation | 12 | 205 | 9 | 0.7 | True |
| [mutation-upgrade-reload-loses-draft](evidence/20261130T120544589216Z/mutation-upgrade-reload-loses-draft/tlc.txt) | NoDraftLoss | 12 | 1163 | 6 | 0.76 | True |
| [mutation-stale-page-safe](evidence/20261130T120544589216Z/mutation-stale-page-safe/tlc.txt) | SafeReload | 12 | 6319 | 9 | 1.22 | True |
| [mutation-cache-private-api](evidence/20261130T120544589216Z/mutation-cache-private-api/tlc.txt) | NoApiCache | 12 | 22 | 2 | 1.06 | True |
| [mutation-mix-builds](evidence/20261130T120544589216Z/mutation-mix-builds/tlc.txt) | NoMixedBuild | 12 | 5056 | 8 | 1.15 | True |
| [mutation-delete-old-cache](evidence/20261130T120544589216Z/mutation-delete-old-cache/tlc.txt) | OldHashIdentity | 12 | 1249 | 7 | 1.06 | True |
| [mutation-old-hash-served-new](evidence/20261130T120544589216Z/mutation-old-hash-served-new/tlc.txt) | OldHashIdentity | 12 | 1249 | 7 | 0.75 | True |
| [mutation-activate-before-complete](evidence/20261130T120544589216Z/mutation-activate-before-complete/tlc.txt) | CompleteBeforeActivate | 12 | 427 | 4 | 0.76 | True |
| [boundary-finite-loss-no-global-liveness](evidence/20261130T120544589216Z/boundary-finite-loss-no-global-liveness/tlc.txt) | EventuallySent | 13 | 43 | 8 | 0.74 | True |
| [witness-refresh-error-stays-blocked](evidence/20261130T120544589216Z/witness-refresh-error-stays-blocked/tlc.txt) | WRefreshBlocked | 12 | 26 | 3 | 0.73 | True |
| [mutation-cache-private-auth](evidence/20261130T120544589216Z/mutation-cache-private-auth/tlc.txt) | NoAuthCache | 12 | 21 | 2 | 0.69 | True |
| [mutation-cache-private-user-image](evidence/20261130T120544589216Z/mutation-cache-private-user-image/tlc.txt) | NoUserImageCache | 12 | 23 | 2 | 0.69 | True |

Bounded checks, not an unbounded or implementation proof. See README for assumptions.
