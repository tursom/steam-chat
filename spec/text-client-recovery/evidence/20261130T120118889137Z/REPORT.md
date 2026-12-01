# TLC results

All expectations matched: **True**. Input hashes unchanged: **True**.

Evidence: [20261130T120118889137Z](evidence/20261130T120118889137Z/manifest.json).

| Case | Expected | Exit | Distinct states | Trace states | Seconds | Matched |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [small-text-safety](evidence/20261130T120118889137Z/small-text-safety/tlc.txt) | pass | 0 | 393 | 0 | 0.76 | True |
| [small-text-liveness](evidence/20261130T120118889137Z/small-text-liveness/tlc.txt) | pass | 0 | 393 | 0 | 0.78 | True |
| [small-shell-safety](evidence/20261130T120118889137Z/small-shell-safety/tlc.txt) | pass | 0 | 5368 | 0 | 0.96 | True |
| [small-shell-liveness](evidence/20261130T120118889137Z/small-shell-liveness/tlc.txt) | pass | 0 | 5,368 | 0 | 1.59 | True |

Bounded checks, not an unbounded or implementation proof. See README for assumptions.
