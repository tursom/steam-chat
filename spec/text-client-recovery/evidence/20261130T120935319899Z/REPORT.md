# TLC results

All expectations matched: **False**. Input hashes unchanged: **True**.

Evidence: [20261130T120935319899Z](evidence/20261130T120935319899Z/manifest.json).

| Case | Expected | Exit | Distinct states | Trace states | Seconds | Matched |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [witness-recovered-unknown-stop](evidence/20261130T120935319899Z/witness-recovered-unknown-stop/tlc.txt) | WUnknownStop | 12 | 5997 | 8 | 0.82 | True |
| [witness-partial-preserves-true](evidence/20261130T120935319899Z/witness-partial-preserves-true/tlc.txt) | WPartialTrue | 12 | 72 | 4 | 0.76 | True |
| [mutation-reopen-id-duplicates](evidence/20261130T120935319899Z/mutation-reopen-id-duplicates/tlc.txt) | AtMostOnce | 12 | 362 | 11 | 0.74 | True |
| [witness-every-legacy-attempt-refreshes](evidence/20261130T120935319899Z/witness-every-legacy-attempt-refreshes/tlc.txt) | WTwoLegacyRefresh | 12 | 160 | 7 | 0.75 | True |
| [witness-context-change-at-post-stops](evidence/20261130T120935319899Z/witness-context-change-at-post-stops/tlc.txt) | WContextStops | 12 | 1375 | 6 | 0.74 | True |
| [witness-live-unknown-stops-writes](evidence/20261130T120935319899Z/witness-live-unknown-stops-writes/tlc.txt) | WLiveUnknownStop | 12 | 5993 | 8 | 0.92 | True |
| [boundary-busy-page-no-unconditional-reload](evidence/20261130T120935319899Z/boundary-busy-page-no-unconditional-reload/tlc.txt) | EventuallySafeReload | 13 | 232 | 16 | 0.73 | False |

Bounded checks, not an unbounded or implementation proof. See README for assumptions.
