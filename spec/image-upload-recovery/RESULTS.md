# TLC results

All expectations matched: **True**. Input hashes unchanged: **True**.

Evidence: [20261130T075548116280Z](evidence/20261130T075548116280Z/manifest.json).

| Case | Expected | Exit | Distinct states | Trace states | Seconds | Matched |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [small-complete-intent](evidence/20261130T075548116280Z/small-complete-intent/tlc.txt) | pass | 0 | 202 | 0 | 0.76 | True |
| [fault-intent](evidence/20261130T075548116280Z/fault-intent/tlc.txt) | pass | 0 | 20252 | 0 | 1.0 | True |
| [healthy-recovery](evidence/20261130T075548116280Z/healthy-recovery/tlc.txt) | pass | 0 | 3,263 | 0 | 0.93 | True |
| [fault-recovery](evidence/20261130T075548116280Z/fault-recovery/tlc.txt) | pass | 0 | 352434 | 0 | 2.59 | True |
| [mutation-no-intent](evidence/20261130T075548116280Z/mutation-no-intent/tlc.txt) | IntentBeforeStart | 12 | 201 | 4 | 0.68 | True |
| [mutation-split-start](evidence/20261130T075548116280Z/mutation-split-start/tlc.txt) | AtMostOnce | 12 | 238 | 11 | 0.7 | True |
| [mutation-gc-reopen](evidence/20261130T075548116280Z/mutation-gc-reopen/tlc.txt) | AtMostOnce | 12 | 16388 | 11 | 0.89 | True |
| [mutation-unknown-repost](evidence/20261130T075548116280Z/mutation-unknown-repost/tlc.txt) | AtMostOnce | 12 | 12155 | 10 | 0.84 | True |
| [mutation-uncertain-repost](evidence/20261130T075548116280Z/mutation-uncertain-repost/tlc.txt) | UncertainNeverExecutes | 12 | 5198 | 8 | 0.79 | True |
| [mutation-digest-binding](evidence/20261130T075548116280Z/mutation-digest-binding/tlc.txt) | ContentBound | 12 | 3034 | 7 | 0.75 | True |
| [mutation-sent-downgrade](evidence/20261130T075548116280Z/mutation-sent-downgrade/tlc.txt) | SentSurvivesReceiptError | 12 | 2782 | 7 | 0.76 | True |
| [mutation-context](evidence/20261130T075548116280Z/mutation-context/tlc.txt) | SafeAutoPost | 12 | 417 | 5 | 0.71 | True |
| [mutation-error-missing](evidence/20261130T075548116280Z/mutation-error-missing/tlc.txt) | SafeAutoPost | 12 | 195 | 4 | 0.67 | True |
| [mutation-unknown-auto](evidence/20261130T075548116280Z/mutation-unknown-auto/tlc.txt) | SafeAutoPost | 12 | 922 | 5 | 0.67 | True |
| [mutation-active-repost](evidence/20261130T075548116280Z/mutation-active-repost/tlc.txt) | SafeAutoPost | 12 | 168 | 7 | 0.69 | True |
| [mutation-budget](evidence/20261130T075548116280Z/mutation-budget/tlc.txt) | BudgetBound | 12 | 3280 | 8 | 0.75 | True |
| [boundary-finite-poll-budget](evidence/20261130T075548116280Z/boundary-finite-poll-budget/tlc.txt) | EventuallySent | 13 | 3,263 | 15 | 0.93 | True |
| [boundary-finite-transient-loss](evidence/20261130T075548116280Z/boundary-finite-transient-loss/tlc.txt) | EventuallySent | 13 | 121 | 9 | 0.71 | True |
| [witness-concurrent-loads](evidence/20261130T075548116280Z/witness-concurrent-loads/tlc.txt) | WConcurrent | 12 | 563 | 5 | 0.69 | True |
| [witness-crash-unknown](evidence/20261130T075548116280Z/witness-crash-unknown/tlc.txt) | WCrashUnknown | 12 | 2789 | 7 | 0.77 | True |
| [witness-sent-receipt-failure](evidence/20261130T075548116280Z/witness-sent-receipt-failure/tlc.txt) | WSentWriteFailure | 12 | 5129 | 8 | 0.82 | True |
| [witness-durable-sent](evidence/20261130T075548116280Z/witness-durable-sent/tlc.txt) | WDurableSent | 12 | 8364 | 9 | 0.9 | True |
| [witness-registration-uncertain](evidence/20261130T075548116280Z/witness-registration-uncertain/tlc.txt) | WRegisterUnknown | 12 | 561 | 5 | 0.92 | True |
| [witness-read-error-not-missing](evidence/20261130T075548116280Z/witness-read-error-not-missing/tlc.txt) | WReadError | 12 | 73 | 3 | 0.78 | True |
| [witness-registration-failed](evidence/20261130T075548116280Z/witness-registration-failed/tlc.txt) | WWriteFailure | 12 | 203 | 4 | 0.68 | True |
| [witness-gc-unknown](evidence/20261130T075548116280Z/witness-gc-unknown/tlc.txt) | WGCUnknown | 12 | 5133 | 8 | 0.81 | True |
| [witness-not-received-recovered](evidence/20261130T075548116280Z/witness-not-received-recovered/tlc.txt) | WLostRecovered | 12 | 762 | 11 | 0.72 | True |
| [witness-lost-reply-recovered](evidence/20261130T075548116280Z/witness-lost-reply-recovered/tlc.txt) | WReplyRecovered | 12 | 488 | 9 | 0.71 | True |
| [witness-early-missing-concurrent](evidence/20261130T075548116280Z/witness-early-missing-concurrent/tlc.txt) | WEarlyMissingConcurrent | 12 | 2000 | 13 | 0.7 | True |
| [witness-prepared-recovered](evidence/20261130T075548116280Z/witness-prepared-recovered/tlc.txt) | WPreparedRecovered | 12 | 1114 | 11 | 0.69 | True |
| [witness-recovered-unknown-stop](evidence/20261130T075548116280Z/witness-recovered-unknown-stop/tlc.txt) | WUnknownStops | 12 | 4080 | 8 | 0.77 | True |
| [witness-context-stop](evidence/20261130T075548116280Z/witness-context-stop/tlc.txt) | WContextStops | 12 | 456 | 5 | 0.69 | True |

Bounded checks, not an unbounded or implementation proof. See README for assumptions.
