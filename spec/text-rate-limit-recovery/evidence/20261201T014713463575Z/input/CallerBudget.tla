-------------------------- MODULE CallerBudget --------------------------
EXTENDS Naturals, Sequences, TLC
CONSTANTS Bug, Budget, MaxRetries, Scenario, Cap
VARIABLES b
vars == <<b>>
Init == b = [segment |-> 1, phase |-> "sending", sent |-> <<FALSE, FALSE, FALSE>>,
             calls |-> <<1, 0, 0>>, frozen |-> <<0, 0, 0>>, total |-> 0, local |-> 0, writes |-> 0,
             now |-> 0, deadline |-> Budget, until |-> 0, active |-> TRUE,
             badWrite |-> FALSE, badAdvance |-> FALSE]
Allowed == b.active /\ Cap /\ b.now < b.deadline /\ b.total < MaxRetries
Ack ==
  /\ b.phase = "sending"
  /\ b' = [b EXCEPT !.sent[b.segment] = TRUE, !.frozen[b.segment] = b.calls[b.segment],
            !.phase = "confirmed"]
Rate84 ==
  /\ b.phase = "sending" /\ b.segment > 1 /\ b.local < 2
  /\ b' = [b EXCEPT !.phase = "wait", !.until = b.now + 1]
Retry ==
  \* Composition abstraction: combine write + SDK, excluding zero-call local
  \* barrier rejection. RateRecovery separately accounts for that consumed write.
  /\ b.phase = "wait" /\ b.now >= b.until /\ Allowed
  /\ b' = [b EXCEPT !.phase = "sending", !.total = @ + 1,
            !.local = @ + 1, !.writes = @ + 1, !.calls[b.segment] = @ + 1,
            !.badWrite = (@ \/ b.writes >= MaxRetries \/ b.now >= Budget)]
Advance ==
  /\ b.phase = "confirmed" /\ b.segment < 3
  /\ b.active /\ b.now < b.deadline
  /\ b' = [b EXCEPT !.segment = @ + 1, !.phase = "sending", !.local = 0,
            !.calls[b.segment + 1] = @ + 1,
            !.total = IF Bug = "segment-reset" THEN 0 ELSE @,
            !.deadline = IF Bug = "deadline-reset" THEN b.now + Budget ELSE @,
            !.badAdvance = (@ \/ ~b.sent[b.segment] \/ b.now >= Budget)]
Finish ==
  /\ b.phase = "confirmed" /\ b.segment = 3 /\ b.active /\ b.now < b.deadline
  /\ b' = [b EXCEPT !.phase = "images"]
Stop ==
  /\ b.active /\ (b.now >= b.deadline \/ (b.phase = "wait" /\ b.total >= MaxRetries))
  /\ b' = [b EXCEPT !.active = FALSE]
Tick ==
  /\ b.now < 2 * Budget
  /\ b' = [b EXCEPT !.now = @ + 1]
Next == Ack \/ Rate84 \/ Retry \/ Advance \/ Finish \/ Stop \/ Tick
Spec == Init /\ [][Next]_vars
TypeOK == /\ b.segment \in 1..3 /\ b.now \in 0..(2 * Budget)
          /\ b.writes \in 0..4 /\ b.calls[1] = 1
InvocationBudget == ~b.badWrite /\ b.writes <= MaxRetries
OriginalDeadline == b.deadline = Budget /\ ~b.badAdvance
PrefixFrozen == \A i \in 1..3 : b.sent[i] => b.calls[i] = b.frozen[i]
WAcrossSegments == ~(b.phase = "images" /\ b.writes = 3 /\ b.calls = <<1, 3, 2>>)
WStoppedSuffix == ~(~b.active /\ b.segment = 3 /\ b.writes = 3 /\ ~b.sent[3] /\ b.now < Budget)
=============================================================================
