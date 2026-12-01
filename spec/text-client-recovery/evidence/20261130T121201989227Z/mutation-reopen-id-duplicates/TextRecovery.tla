-------------------------- MODULE TextRecovery --------------------------
EXTENDS Naturals, Sequences, TLC
CONSTANTS Bug, Faults, Budget, Scenario
VARIABLES s, c, audit
vars == <<s, c, audit>>
Binding == <<"owner", "session", "account", "peer", "raw", "digest", "prev">>
Origins == {"lost-post", "delayed-post", "lost-reply", "clear-reply"}
Caps == {"legacy", "text-old", "recovery"}
Init ==
  /\ s = [intent |-> FALSE, live |-> "none", calls |-> 0, ack |-> FALSE,
           receipt |-> FALSE, req |-> <<"wire", "idle">>, crashed |-> FALSE]
  /\ c \in [origin : Origins, flow : {"send", "caps"}, backend : Caps,
             cap : {"unknown"}, phase : {"init"}, answer : {"none"},
             authority : {FALSE}, posts : {0}, replayID : {1}, payload : {Binding},
             context : {"same"}, halt : {FALSE}, expired : {FALSE},
             paused : {FALSE}, sent : {FALSE}, continued : {FALSE},
             fresh : {FALSE}, seenTrue : {FALSE}, partial : {FALSE},
             refreshFailed : {FALSE}, legacy : {FALSE}, legacyCount : {0}, capReads : {0}]
  /\ (Scenario = "all" \/ c.flow = Scenario)
  /\ (c.flow = "send" => c.backend \in {"text-old", "recovery"})
  /\ audit = [badWrite |-> FALSE, badLegacy |-> FALSE, erasedTrue |-> FALSE,
               lostReply |-> FALSE, gotMissing |-> FALSE, readonlySeen |-> FALSE,
               stoppedGet |-> FALSE, earlyMissing |-> FALSE, concurrent |-> FALSE,
               echo |-> FALSE, badContinue |-> FALSE, partialAfterTrue |-> FALSE,
               stoppedAtWrite |-> FALSE]

\* A recovery entry assumes an already advertised capability; caps flow separately
\* checks the launch gate, including old text protocol and actual legacy servers.
Start ==
  /\ c.phase = "init"
  /\ c' = [c EXCEPT !.phase = IF c.flow = "caps" THEN "refresh" ELSE
                   IF c.origin \in {"lost-reply", "clear-reply"} THEN "await" ELSE "query",
            !.cap = IF c.flow = "caps" THEN "unknown" ELSE c.backend,
            !.seenTrue = (c.flow = "send" /\ c.backend \in {"text-old", "recovery"}),
            !.paused = FALSE]
  /\ s' = [s EXCEPT !.req[1] = IF c.flow = "caps" \/ c.origin = "lost-post" THEN "lost" ELSE "wire"]
  /\ UNCHANGED audit

PartialAuth ==
  /\ c.flow = "caps" /\ c.phase # "init" /\ ~c.partial /\ ~c.legacy
  /\ c' = [c EXCEPT !.partial = TRUE,
            !.cap = IF Bug = "partial-false" THEN "legacy" ELSE @,
            !.phase = IF Bug = "partial-false" THEN "legacy-ready" ELSE @,
            !.fresh = IF Bug = "partial-false" THEN FALSE ELSE @]
  /\ audit' = [audit EXCEPT !.erasedTrue = (@ \/ (c.seenTrue /\ Bug = "partial-false")),
                !.partialAfterTrue = c.seenTrue]
  /\ UNCHANGED s
RefreshError ==
  /\ c.flow = "caps" /\ c.phase = "refresh" /\ ~c.refreshFailed
  /\ c' = [c EXCEPT !.refreshFailed = TRUE, !.fresh = FALSE,
            !.phase = IF Bug = "refresh-fallback" THEN "legacy-ready" ELSE @,
            !.cap = IF Bug = "refresh-fallback" THEN "legacy" ELSE @]
  /\ UNCHANGED <<s, audit>>
FullCaps ==
  /\ c.flow = "caps" /\ c.phase = "refresh"
  /\ c' = [c EXCEPT !.cap = c.backend, !.fresh = TRUE,
            !.seenTrue = (@ \/ c.backend \in {"text-old", "recovery"}), !.capReads = @ + 1,
            !.phase = IF c.backend = "legacy" THEN "legacy-ready" ELSE "ready"]
  /\ UNCHANGED <<s, audit>>
PrepareLegacy ==
  /\ c.flow = "caps" /\ c.phase = "legacy-ready"
  /\ (c.fresh \/ Bug \in {"partial-false", "refresh-fallback"})
  /\ c' = [c EXCEPT !.legacy = TRUE, !.fresh = FALSE, !.phase = "done", !.legacyCount = @ + 1]
  /\ audit' = [audit EXCEPT !.badLegacy = (@ \/ ~c.fresh \/ c.cap # "legacy" \/ c.backend # "legacy")]
  /\ UNCHANGED s
RestartLegacy ==
  /\ c.flow = "caps" /\ c.phase = "done" /\ c.legacyCount = 1
  /\ c' = [c EXCEPT !.phase = "refresh", !.legacy = FALSE, !.fresh = FALSE]
  /\ UNCHANGED <<s, audit>>

Arrive(r) ==
  /\ c.flow = "send" /\ c.phase # "init" /\ s.req[r] = "wire"
  /\ s' = [s EXCEPT !.req[r] = "ready"]
  /\ audit' = [audit EXCEPT !.concurrent = (@ \/ s'.req = <<"ready", "ready">>)]
  /\ UNCHANGED c
Handle(r) ==
  /\ c.flow = "send" /\ s.req[r] = "ready"
  /\ s' = [s EXCEPT !.req[r] = "done", !.intent = TRUE,
            !.live = IF ~s.intent \/ (r = 2 /\ c.replayID = 2) THEN "queued" ELSE @]
  /\ UNCHANGED <<c, audit>>
Invoke ==
  /\ s.live = "queued" /\ s.calls < 2
  /\ s' = [s EXCEPT !.live = "sending", !.calls = @ + 1]
  /\ UNCHANGED <<c, audit>>
Ack ==
  /\ s.live \in {"sending", "unknown"}
  /\ s' = [s EXCEPT !.live = "sent", !.ack = TRUE]
  /\ UNCHANGED <<c, audit>>
Persist ==
  /\ s.live = "sent" /\ ~s.receipt
  /\ s' = [s EXCEPT !.receipt = TRUE]
  /\ UNCHANGED <<c, audit>>
PostReply ==
  /\ c.phase = "await" /\ s.req[1] = "done"
  /\ c' = [c EXCEPT !.phase = IF c.origin = "clear-reply" /\ s.live = "sent" THEN "sent" ELSE "query",
            !.sent = (c.origin = "clear-reply" /\ s.live = "sent")]
  /\ audit' = [audit EXCEPT !.lostReply = (c.origin = "lost-reply")]
  /\ UNCHANGED s
View == IF s.receipt \/ s.live = "sent" THEN "sent"
        ELSE IF s.live # "none" THEN s.live
        ELSE IF s.intent THEN "recovered-unknown" ELSE "missing410"
Get ==
  /\ c.flow = "send" /\ c.phase = "query"
  /\ c' = [c EXCEPT !.phase = "apply", !.answer = View,
            !.authority = (View = "missing410")]
  /\ audit' = [audit EXCEPT !.gotMissing = (@ \/ View = "missing410"),
                !.earlyMissing = (@ \/ (View = "missing410" /\ s.req[1] \in {"wire", "ready"})),
                !.readonlySeen = (@ \/ View \in {"queued", "sending", "sent"}),
                !.stoppedGet = (@ \/ c.halt)]
  /\ UNCHANGED s
GetError ==
  /\ Faults /\ c.flow = "send" /\ c.phase = "query"
  /\ c' = [c EXCEPT !.phase = "apply", !.authority = FALSE,
            !.answer = IF Bug = "error-missing" THEN "missing410" ELSE "error503"]
  /\ audit' = [audit EXCEPT !.stoppedGet = (@ \/ c.halt)]
  /\ UNCHANGED s
Candidate == c.answer = "missing410"
             \/ (Bug = "unknown-repost" /\ c.answer \in {"unknown", "recovered-unknown"})
             \/ (Bug = "active-repost" /\ c.answer \in {"queued", "sending", "sent"})
Eligible == c.cap = "recovery" /\ ~c.halt /\ ~c.expired /\ c.posts < Budget
            /\ c.context = "same"
WriteGate == Eligible
             \/ (Bug = "context" /\ c.cap = "recovery" /\ ~c.halt /\ ~c.expired /\ c.posts < Budget)
             \/ (Bug = "budget" /\ c.cap = "recovery" /\ c.context = "same" /\ ~c.expired /\ c.posts < 2)
             \/ (Bug = "deadline" /\ c.cap = "recovery" /\ c.context = "same" /\ c.posts < Budget)
Apply ==
  /\ c.phase = "apply"
  /\ c' = [c EXCEPT
       !.phase = IF Candidate /\ WriteGate THEN "post"
                 ELSE IF c.answer = "sent" THEN "sent" ELSE "query",
       !.sent = (@ \/ c.answer = "sent"),
       !.halt = (@ \/ (c.answer \in {"unknown", "recovered-unknown"} /\ Bug # "unknown-repost")),
       !.paused = (@ \/ c.answer \in {"unknown", "recovered-unknown", "error503"})]
  /\ UNCHANGED <<s, audit>>
AutoPost ==
  /\ c.phase = "post" /\ s.req[2] \in {"idle", "done", "lost"}
  /\ WriteGate
  /\ c' = [c EXCEPT !.phase = "query", !.posts = @ + 1,
            !.replayID = IF Bug = "new-id" THEN 2 ELSE 1,
            !.payload = IF Bug = "raw-changed" THEN [Binding EXCEPT ![5] = "edited"] ELSE Binding,
            !.halt = (c.posts + 1 >= Budget),
            !.paused = (@ \/ c.posts + 1 >= Budget)]
  /\ s' = [s EXCEPT !.req[2] = "wire"]
  /\ audit' = [audit EXCEPT !.badWrite = (@ \/ c.context # "same" \/ c.expired
                \/ c.cap # "recovery" \/ c.halt \/ c.posts >= Budget
                \/ c.answer # "missing410" \/ ~c.authority)]
StopChanged ==
  /\ c.phase = "post" /\ ~WriteGate
  /\ c' = [c EXCEPT !.phase = "query", !.halt = TRUE, !.paused = TRUE]
  /\ audit' = [audit EXCEPT !.stoppedAtWrite = TRUE]
  /\ UNCHANGED s
ChangeContext ==
  /\ Faults /\ c.flow = "send" /\ c.phase # "init" /\ c.context = "same"
  /\ \E changed \in {"owner", "session", "account", "peer", "raw", "cancel"} :
       c' = [c EXCEPT !.context = changed, !.paused = TRUE]
  /\ UNCHANGED <<s, audit>>
Deadline ==
  /\ Faults /\ c.flow = "send" /\ c.phase # "init" /\ ~c.expired
  /\ c' = [c EXCEPT !.expired = TRUE, !.halt = TRUE, !.paused = TRUE]
  /\ UNCHANGED <<s, audit>>
Unknown ==
  /\ Faults /\ s.live = "sending"
  /\ s' = [s EXCEPT !.live = "unknown"]
  /\ UNCHANGED <<c, audit>>
Crash ==
  /\ Faults /\ c.flow = "send" /\ ~s.crashed
  /\ s' = [s EXCEPT !.crashed = TRUE, !.live = "none",
            !.req = [r \in 1..2 |-> IF s.req[r] = "ready" THEN "done" ELSE s.req[r]]]
  /\ UNCHANGED <<c, audit>>
DropReplay ==
  /\ Faults /\ s.req[2] = "wire"
  /\ s' = [s EXCEPT !.req[2] = "lost"]
  /\ UNCHANGED <<c, audit>>
HistoryEcho ==
  /\ Faults /\ c.flow = "send" /\ c.phase # "init" /\ ~audit.echo
  /\ audit' = [audit EXCEPT !.echo = TRUE]
  /\ c' = IF Bug = "echo-success" THEN [c EXCEPT !.sent = TRUE, !.phase = "sent"] ELSE c
  /\ UNCHANGED s
Continue ==
  /\ c.sent /\ ~c.continued
  /\ ((~c.paused /\ c.context = "same" /\ ~c.expired)
       \/ Bug = "background-continue")
  /\ c' = [c EXCEPT !.continued = TRUE]
  /\ audit' = [audit EXCEPT !.badContinue = (c.paused \/ c.context # "same" \/ c.expired)]
  /\ UNCHANGED s
HealthyNext == Start \/ (\E r \in 1..2 : Arrive(r) \/ Handle(r)) \/ Invoke \/ Ack
               \/ Persist \/ PostReply \/ Get \/ Apply \/ AutoPost \/ StopChanged \/ Continue
Next == HealthyNext \/ PartialAuth \/ RefreshError \/ FullCaps \/ PrepareLegacy \/ RestartLegacy
        \/ GetError \/ ChangeContext \/ Deadline \/ Unknown \/ Crash \/ DropReplay \/ HistoryEcho
Spec == Init /\ [][Next]_vars
HealthyInit == Init /\ c.flow = "send" /\ c.backend = "recovery"
Fairness == WF_vars(Start) /\ (\A r \in 1..2 : WF_vars(Arrive(r)) /\ WF_vars(Handle(r)))
            /\ WF_vars(Invoke) /\ WF_vars(Ack) /\ WF_vars(PostReply)
            /\ WF_vars(Get) /\ WF_vars(Apply) /\ WF_vars(AutoPost) /\ WF_vars(StopChanged)
HealthySpec == HealthyInit /\ [][HealthyNext]_vars /\ Fairness
\* At most one replay loss, then a healthy fair suffix; still insufficient with Budget=1.
FiniteLossInit == HealthyInit /\ c.origin = "lost-post"
FiniteLossSpec == FiniteLossInit /\ [][HealthyNext \/ DropReplay]_vars /\ Fairness
AtMostOnce == s.calls <= 1
TypeOK == /\ s.calls \in 0..2 /\ s.intent \in BOOLEAN /\ s.ack \in BOOLEAN
          /\ s.live \in {"none", "queued", "sending", "sent", "unknown"}
          /\ s.req \in [{1, 2} -> {"wire", "idle", "lost", "ready", "done"}]
          /\ c.posts \in 0..2 /\ c.cap \in Caps \cup {"unknown"}
          /\ c.legacyCount \in 0..2 /\ c.capReads \in 0..2
          /\ c.payload \in Seq(STRING) /\ c.context \in {"same", "owner", "session", "account", "peer", "raw", "cancel"}
IntentBeforeCall == s.calls > 0 => s.intent
SafeWrite == ~audit.badWrite
SameIdentity == c.replayID = 1 /\ c.payload = Binding
BudgetBound == c.posts <= Budget
MissingAuthority == c.answer = "missing410" => c.authority
LegacyFresh == ~audit.badLegacy
StickyCapability == ~audit.erasedTrue
ConfirmedSent == c.sent => s.ack
BatchContinuation == ~audit.badContinue
EventuallySent == <>c.sent
WLostPost == ~(c.origin = "lost-post" /\ audit.gotMissing /\ c.posts = 1 /\ c.sent /\ s.calls = 1)
WLostReply == ~(c.origin = "lost-reply" /\ audit.lostReply /\ c.posts = 0 /\ c.sent /\ s.calls = 1)
WEarlyMissing == ~(audit.earlyMissing /\ audit.concurrent /\ c.posts = 1 /\ c.sent /\ s.calls = 1)
WStoppedPoll == ~(c.expired /\ audit.stoppedGet /\ c.sent /\ c.posts = 0)
WUnknownStop == ~(c.answer = "recovered-unknown" /\ c.halt /\ c.posts = 0 /\ s.calls = 1
                  /\ ~c.expired /\ c.phase = "query")
WOldCapability == ~(c.backend = "text-old" /\ c.origin = "lost-post" /\ audit.gotMissing /\ c.posts = 0 /\ c.phase = "apply")
WLegacy == ~(c.flow = "caps" /\ c.backend = "legacy" /\ c.legacy /\ ~audit.badLegacy)
WPartialTrue == ~(c.seenTrue /\ audit.partialAfterTrue /\ c.partial /\ c.cap = "recovery" /\ ~c.legacy)
WTwoLegacyRefresh == ~(c.legacyCount = 2 /\ c.capReads = 2 /\ ~audit.badLegacy)
WRefreshBlocked == ~(c.refreshFailed /\ c.phase = "refresh" /\ c.cap = "unknown" /\ ~c.legacy)
WContextStops == ~(audit.stoppedAtWrite /\ c.context # "same" /\ c.posts = 0 /\ c.halt /\ ~c.expired)
WLiveUnknownStop == ~(c.answer = "unknown" /\ s.live = "unknown" /\ c.halt /\ c.posts = 0
                      /\ ~c.expired /\ c.phase = "query")
WClearContinuation == ~(c.continued /\ c.origin = "clear-reply" /\ ~c.paused /\ c.sent)
WRecoveryContinuation == ~(c.continued /\ c.origin = "lost-post" /\ c.posts = 1 /\ ~c.paused /\ c.sent)
=============================================================================
