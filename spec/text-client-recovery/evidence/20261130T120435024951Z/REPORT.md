# TLC results

All expectations matched: **False**. Input hashes unchanged: **True**.

Evidence: [20261130T120435024951Z](evidence/20261130T120435024951Z/manifest.json).

| Case | Expected | Exit | Distinct states | Trace states | Seconds | Matched |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [small-text-safety](evidence/20261130T120435024951Z/small-text-safety/tlc.txt) | pass | 0 | 393 | 0 | 0.82 | True |
| [small-text-liveness](evidence/20261130T120435024951Z/small-text-liveness/tlc.txt) | pass | 0 | 393 | 0 | 0.85 | True |
| [small-shell-safety](evidence/20261130T120435024951Z/small-shell-safety/tlc.txt) | pass | 0 | 5368 | 0 | 1.1 | True |
| [small-shell-liveness](evidence/20261130T120435024951Z/small-shell-liveness/tlc.txt) | pass | 0 | 5,368 | 0 | 1.72 | True |
| [witness-lost-post-missing-same-id-sent](evidence/20261130T120435024951Z/witness-lost-post-missing-same-id-sent/tlc.txt) | WLostPost | 12 | 226 | 11 | 0.7 | False |
| [witness-worker-activation-preserves-busy-page](evidence/20261130T120435024951Z/witness-worker-activation-preserves-busy-page/tlc.txt) | WBusyActivation | 12 | 1227 | 6 | 0.75 | False |
| [boundary-finite-loss-no-global-liveness](evidence/20261130T120435024951Z/boundary-finite-loss-no-global-liveness/tlc.txt) | EventuallySent | 13 | 43 | 8 | 0.74 | False |

Bounded checks, not an unbounded or implementation proof. See README for assumptions.
