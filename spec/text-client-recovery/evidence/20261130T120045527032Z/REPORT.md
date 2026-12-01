# TLC results

All expectations matched: **False**. Input hashes unchanged: **True**.

Evidence: [20261130T120045527032Z](evidence/20261130T120045527032Z/manifest.json).

| Case | Expected | Exit | Distinct states | Trace states | Seconds | Matched |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [small-text-safety](evidence/20261130T120045527032Z/small-text-safety/tlc.txt) | pass | 150 | None | 0 | 0.21 | False |
| [small-text-liveness](evidence/20261130T120045527032Z/small-text-liveness/tlc.txt) | pass | 150 | None | 0 | 0.21 | False |
| [small-shell-safety](evidence/20261130T120045527032Z/small-shell-safety/tlc.txt) | pass | 0 | 5368 | 0 | 0.92 | True |
| [small-shell-liveness](evidence/20261130T120045527032Z/small-shell-liveness/tlc.txt) | pass | 0 | 5,368 | 0 | 1.58 | True |

Bounded checks, not an unbounded or implementation proof. See README for assumptions.
