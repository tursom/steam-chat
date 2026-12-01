-------------------------- MODULE RateRecovery --------------------------
EXTENDS Naturals, Sequences, FiniteSets, TLC
CONSTANTS Bug, Scenario, Cap, MaxRetries, Budget
VARIABLES s, c, a
vars == <<s, c, a>>
Binding == <<"owner", "session", "account", "peer", "raw", "operation-2">>
Max(x,y) == IF x > y THEN x ELSE y
FailureKinds == {"unknown", "recovered", "transport", "auth", "version0", "notretryable", "wrongcode"}
StopReasons == {"context", "session", "account", "peer", "raw", "pause", "dismiss", "cancel", "read-error", "reload"}
MixedKinds == {"mixed-unknown", "mixed-readfault"}

Init ==
  /\ s = [state |-> IF Scenario = "restore" THEN "failed" ELSE "none", version |-> 1,
           notSent |-> (Scenario = "restore"), retryable |-> (Scenario = "restore"),
           recovered |-> FALSE, code |-> IF Scenario = "restore" THEN "steam_rate_limited" ELSE "none",
           calls |-> IF Scenario = "restore" THEN 1 ELSE 0, ack |-> FALSE,
           rateEvents |-> IF Scenario = "restore" THEN 1 ELSE 0,
           eventAt |-> IF Scenario = "restore" THEN 1 ELSE 0,
           accountUntil |-> IF Scenario = "restore" THEN 1 ELSE 0,
           claims |-> [v \in 0..12 |-> 0], running |-> FALSE]
  /\ c = [phase |-> IF Scenario = "restore" THEN "observe" ELSE "first",
           active |-> (Scenario # "restore"), reason |-> "none",
           now |-> 0, until |-> 0, seenEvent |-> 0, retries |-> 0,
           view |-> "none", version |-> 0, requestVersion |-> 0, requestEnvelope |-> 0,
           notSent |-> FALSE, retryable |-> FALSE,
           recovered |-> FALSE, code |-> "none", used |-> {}, binding |-> Binding,
           uiSent |-> FALSE, confirmed |-> FALSE, suffix |-> FALSE, images |-> FALSE,
           prefixAck |-> (Scenario = "restore"), prefixCalls |-> 1]
  /\ a = [badAuto |-> FALSE, badSDK |-> FALSE, badContinue |-> FALSE,
           badCooldown |-> FALSE, badIdentity |-> FALSE, badBudget |-> FALSE,
           conflict |-> FALSE, contender |-> FALSE, extended |-> FALSE,
           waitExtension |-> FALSE, sdkExtension |-> FALSE,
           busy |-> FALSE, released |-> FALSE, repeated |-> FALSE,
           late |-> FALSE, ambiguous |-> FALSE, background |-> FALSE,
           blocked |-> FALSE, future |-> FALSE, ackAfterAmbiguous |-> FALSE,
           badRetryBarrier |-> FALSE, rateAfterAmbiguous |-> FALSE,
           badEnvelope |-> FALSE, staleAccepted |-> FALSE, rejectedCalls |-> 0,
           mixedStopped |-> FALSE, laterFailed |-> FALSE, observedLaterFailed |-> FALSE,
           stopRetries |-> 0, stopClaims |-> [v \in 0..12 |-> 0]]

Healthy == c.active /\ c.reason = "none" /\ c.binding = Binding /\ c.now < Budget
Eligible == c.view = "failed" /\ c.notSent /\ c.retryable /\ ~c.recovered
            /\ c.version > 0 /\ c.code = "steam_rate_limited"
Permit == Healthy /\ Cap /\ c.retries < MaxRetries
Candidate == Eligible \/ (Bug \in {"unknown-retry", "eligibility"} /\ c.view \in {"failed", "unknown"})
WritePermit == Permit \/ (Bug = "revive" /\ Cap /\ c.retries < MaxRetries /\ c.now < Budget)
                      \/ (Bug = "deadline" /\ c.active /\ Cap /\ c.retries < MaxRetries)
                      \/ (Bug = "budget" /\ Healthy /\ Cap /\ c.retries < MaxRetries + 1)
                      \/ (Bug = "capability" /\ Healthy /\ c.retries < MaxRetries)

FirstAck ==
  /\ c.phase = "first"
  /\ c' = [c EXCEPT !.prefixAck = TRUE, !.phase = "original"]
  /\ UNCHANGED <<s,a>>
OriginalSDK ==
  /\ c.phase = "original" /\ c.prefixAck
  /\ c' = [c EXCEPT !.phase = "observe"]
  /\ s' = [s EXCEPT !.state = "sending", !.running = TRUE, !.calls = 1]
  /\ UNCHANGED a

Rate84 ==
  /\ s.state = "sending" /\ s.running
  /\ Scenario \notin {"normal"} \cup FailureKinds
  /\ s.rateEvents < (IF Scenario = "repeat" THEN MaxRetries + 1
                      ELSE IF Scenario = "ambiguous-repeat" THEN 2 ELSE 1)
  /\ s' = [s EXCEPT !.state = "failed", !.running = FALSE, !.version = @ + 1,
            !.notSent = TRUE, !.retryable = TRUE, !.code = "steam_rate_limited",
            !.rateEvents = @ + 1, !.eventAt = c.now + 1,
            !.accountUntil = Max(@, c.now + 1)]
  /\ a' = [a EXCEPT !.rateAfterAmbiguous = (@ \/ a.ambiguous)]
  /\ UNCHANGED c
OtherFailure ==
  /\ Scenario \in FailureKinds /\ s.state = "sending" /\ s.running
  /\ s' = [s EXCEPT !.state = IF Scenario \in {"unknown", "recovered", "transport"} THEN "unknown" ELSE "failed",
            !.version = IF Scenario = "version0" THEN 0 ELSE @ + 1,
            !.running = FALSE, !.notSent = Scenario \notin {"unknown", "recovered", "transport"},
            !.recovered = (Scenario = "recovered"),
            !.retryable = Scenario \in {"version0", "wrongcode"},
            !.code = IF Scenario \in {"version0", "notretryable"} THEN "steam_rate_limited" ELSE Scenario]
  /\ UNCHANGED <<c,a>>

Ack ==
  /\ ~s.ack
  /\ ((s.state = "sending" /\
        (Scenario = "normal" \/ (s.rateEvents > 0 /\ Scenario \notin {"repeat", "ambiguous-repeat"})))
      \/ (Scenario = "late" /\ s.state = "failed" /\ (c.phase = "wait" \/ ~c.active))
      \/ (Scenario \in FailureKinds \cup {"restore"} /\ s.state \in {"failed", "unknown"} /\ ~c.active)
      \/ (Scenario = "ambiguous-repeat" /\ s.state = "failed" /\ s.rateEvents = 2 /\ ~c.active)
      \/ (Scenario \in MixedKinds /\ s.state = "failed" /\ a.observedLaterFailed /\ ~c.active))
  /\ s' = [s EXCEPT !.state = "sent", !.version = @ + 1, !.ack = TRUE,
            !.notSent = FALSE, !.retryable = FALSE, !.running = FALSE]
  /\ a' = [a EXCEPT !.late = (@ \/ (s.state = "failed" /\ c.phase = "wait")),
            !.ackAfterAmbiguous = (@ \/ a.ambiguous)]
  /\ UNCHANGED c

\* GET and WS share the same view reducer. Equal-version re-observation is
\* deliberately enabled; stored retryAfterMs is NOT a fresh rate event.
Observe ==
  /\ s.state \notin {"none", "queued"} /\ c.phase # "first" /\ c.phase # "original"
  /\ LET eligible == s.state = "failed" /\ s.notSent /\ s.retryable /\ ~s.recovered
                     /\ s.version > 0 /\ s.code = "steam_rate_limited"
         stop == s.state \in {"failed", "unknown"}
                 /\ (~eligible \/ (~Cap /\ Bug # "capability"))
                 /\ Bug \notin {"unknown-retry", "eligibility"}
         nextUntil == IF s.code = "steam_rate_limited"
                      THEN IF Bug = "stale-delay" THEN Max(c.until, c.now + 1)
                           ELSE IF s.rateEvents > c.seenEvent \/ s.eventAt > c.now
                                THEN Max(c.until, s.eventAt) ELSE c.until
                      ELSE c.until
     IN /\ c' = [c EXCEPT !.view = s.state, !.version = s.version,
                !.requestVersion = IF Bug = "mutable-envelope" /\ c.phase = "pending"
                                       /\ s.state = "failed" /\ s.version # c.requestVersion
                                   THEN s.version ELSE @,
                !.notSent = s.notSent, !.retryable = s.retryable, !.recovered = s.recovered,
                !.code = s.code, !.seenEvent = s.rateEvents, !.until = nextUntil,
                !.uiSent = (@ \/ s.state = "sent"),
                !.confirmed = (@ \/ (s.state = "sent" /\ Healthy /\ c.phase \notin {"pending", "ambiguous"})),
                !.active = (@ /\ ~stop),
                !.reason = IF stop /\ @ = "none" THEN "ineligible" ELSE @,
                !.phase = IF c.phase \in {"pending", "ambiguous"} THEN @
                          ELSE IF s.state = "sent" THEN "done"
                          ELSE IF stop THEN "ended"
                          ELSE IF (eligible \/ Bug \in {"unknown-retry", "eligibility"})
                                  /\ c.phase \notin {"barrier", "cas", "pending", "ambiguous"}
                               THEN "wait" ELSE @]
        /\ a' = [a EXCEPT !.badCooldown = (@ \/ nextUntil > Max(c.until, s.eventAt)),
                  !.repeated = (@ \/ (s.code = "steam_rate_limited" /\ c.seenEvent = s.rateEvents /\ c.now > 0)),
                  !.background = (@ \/ (~c.active /\ s.state = "sent")),
                  !.observedLaterFailed = (@ \/ (a.laterFailed /\ eligible))]
  /\ UNCHANGED s

WaitReady ==
  /\ c.phase = "wait" /\ c.now >= c.until /\ WritePermit
  /\ c' = [c EXCEPT !.phase = "barrier"]
  /\ a' = [a EXCEPT !.busy = (Scenario = "extension" /\ ~a.released)]
  /\ UNCHANGED s
ReleaseOtherTask ==
  /\ a.busy
  /\ a' = [a EXCEPT !.busy = FALSE, !.released = TRUE]
  /\ UNCHANGED <<s,c>>
NewAccountRate ==
  /\ Scenario \in {"extension", "stale-race"}
  /\ (~a.extended \/ (s.state = "queued" /\ a.waitExtension /\ ~a.sdkExtension))
  /\ ((c.phase = "barrier" /\ a.busy) \/ s.state = "queued")
  /\ s' = [s EXCEPT !.accountUntil = c.now + 1]
  /\ a' = [a EXCEPT !.extended = TRUE,
            !.waitExtension = (@ \/ c.phase = "barrier"),
            !.sdkExtension = (@ \/ s.state = "queued")]
  /\ UNCHANGED c
FutureRetryAt ==
  /\ Scenario = "future" /\ c.phase = "wait" /\ ~a.future
  /\ s' = [s EXCEPT !.eventAt = c.now + 2, !.accountUntil = Max(@, c.now + 2)]
  /\ a' = [a EXCEPT !.future = TRUE]
  /\ UNCHANGED c
BarrierRead ==
  /\ c.phase = "barrier" /\ ~a.busy
  /\ c' = [c EXCEPT !.phase = IF s.state # "failed" THEN "observe"
                              ELSE IF c.now < s.accountUntil /\ Bug # "barrier" THEN "wait" ELSE "cas",
            !.view = s.state, !.version = s.version, !.notSent = s.notSent,
            !.retryable = s.retryable, !.recovered = s.recovered, !.code = s.code,
            !.until = Max(c.until, s.accountUntil)]
  /\ UNCHANGED <<s,a>>

AutoRetry ==
  /\ c.phase \in {"cas", "wait"} /\ (c.phase = "cas" \/ Bug = "unknown-retry")
  /\ Candidate /\ WritePermit
  /\ (c.now >= Max(c.until, s.accountUntil) \/ Bug = "barrier")
  /\ (c.version \notin c.used \/ Bug = "blind-conflict")
  /\ c' = [c EXCEPT !.phase = "pending", !.retries = @ + 1, !.used = @ \cup {c.version},
            !.requestVersion = c.version, !.requestEnvelope = c.version,
            !.binding = IF Bug = "identity" THEN [Binding EXCEPT ![6] = "new-operation"] ELSE @]
  /\ a' = [a EXCEPT !.badAuto = (@ \/ ~Eligible \/ ~Healthy \/ ~Cap),
            !.badIdentity = (@ \/ Bug = "identity"),
            !.badBudget = (@ \/ c.retries >= MaxRetries \/ c.now >= Budget),
            !.badRetryBarrier = (@ \/ c.now < Max(c.until, s.accountUntil))]
  /\ UNCHANGED s

\* Another original invocation on a parallel client competes for EXACTLY the
\* same captured request version. Atomic claim precedes asynchronous SDK work.
ContenderCAS ==
  /\ Scenario \in {"race", "stale-race"} /\ c.phase = "pending" /\ ~a.contender
  /\ s.state = "failed" /\ s.version = c.requestVersion /\ s.notSent /\ s.retryable
  /\ c.now >= s.accountUntil
  /\ s' = [s EXCEPT !.state = "queued", !.version = @ + 1,
            !.notSent = FALSE, !.retryable = FALSE,
            !.claims[c.requestVersion] = @ + 1]
  /\ a' = [a EXCEPT !.contender = TRUE]
  /\ UNCHANGED c
\* Only the mutant substitutes the latest display version for the posted body.
CASVersion == IF Bug = "stale-cas" THEN c.version ELSE c.requestVersion
ServerCAS ==
  /\ c.phase = "pending"
  /\ (Scenario # "stale-race" \/ (a.blocked /\ c.version = 4))
  /\ IF s.state = "failed" /\ s.version = CASVersion /\ s.notSent /\ s.retryable
           /\ ~s.recovered /\ ~s.running /\ c.now >= s.eventAt
     THEN /\ s' = [s EXCEPT !.state = "queued", !.version = @ + 1,
                    !.notSent = FALSE, !.retryable = FALSE, !.claims[CASVersion] = @ + 1]
          /\ c' = [c EXCEPT !.phase = IF Scenario \in {"ambiguous", "ambiguous-repeat"} THEN "ambiguous" ELSE "observe"]
          /\ a' = [a EXCEPT !.badEnvelope = (@ \/ CASVersion # c.requestEnvelope),
                    !.staleAccepted = (@ \/ s.version # c.requestEnvelope)]
     ELSE /\ c' = [c EXCEPT !.phase = IF Bug = "blind-conflict" THEN "cas" ELSE "observe"]
          /\ a' = [a EXCEPT !.conflict = TRUE]
          /\ UNCHANGED s
\* Mutation of the manager's atomic claim, independently of the client guard.
DuplicateClaim ==
  /\ Bug = "cas" /\ a.contender /\ c.phase = "pending"
  /\ s' = [s EXCEPT !.claims[c.requestVersion] = @ + 1]
  /\ c' = [c EXCEPT !.phase = "observe"]
  /\ UNCHANGED a
RetrySDK ==
  /\ s.state = "queued"
  /\ (c.now >= s.accountUntil \/ Bug = "sdk-barrier")
  /\ s' = [s EXCEPT !.state = "sending", !.running = TRUE, !.calls = @ + 1,
            !.code = "none"]
  /\ a' = [a EXCEPT !.badSDK = (@ \/ c.now < s.accountUntil)]
  /\ UNCHANGED c
\* Local SDK barrier rejects accepted work, publishing another rate-failed
\* version. rateEvents includes this local failure, not only SDK error 84.
\* The consumed automatic write is never refunded; there is no SDK invocation.
SDKRejected ==
  /\ s.state = "queued" /\ c.now < s.accountUntil
  /\ s' = [s EXCEPT !.state = "failed", !.version = @ + 1,
            !.running = FALSE, !.notSent = TRUE, !.retryable = TRUE,
            !.code = "steam_rate_limited", !.rateEvents = @ + 1,
            !.eventAt = s.accountUntil]
  /\ a' = [a EXCEPT !.blocked = TRUE, !.rejectedCalls = s.calls]
  /\ UNCHANGED c
\* Adversarial client observations, not a backend unknown->failed lifecycle.
\* The backend preserves unknown. These slices deliberately compose a sticky
\* stop with a later eligible-looking newer view, then an operation-linked Ack.
MixedStop ==
  /\ Scenario \in MixedKinds /\ c.phase = "wait" /\ c.active /\ ~a.mixedStopped
  /\ c' = [c EXCEPT !.active = FALSE,
            !.view = IF Scenario = "mixed-unknown" THEN "unknown" ELSE @,
            !.reason = IF Scenario = "mixed-unknown" THEN "ineligible" ELSE "read-error"]
  /\ a' = [a EXCEPT !.mixedStopped = TRUE, !.stopRetries = c.retries, !.stopClaims = s.claims]
  /\ UNCHANGED s
AdversarialFailedView ==
  /\ Scenario \in MixedKinds /\ a.mixedStopped /\ ~a.laterFailed
  /\ s.state = "failed"
  /\ s' = [s EXCEPT !.version = @ + 1, !.notSent = TRUE, !.retryable = TRUE,
            !.recovered = FALSE, !.code = "steam_rate_limited", !.rateEvents = @ + 1,
            !.eventAt = c.now + 1, !.accountUntil = Max(@, c.now + 1)]
  /\ a' = [a EXCEPT !.laterFailed = TRUE]
  /\ UNCHANGED c
Ambiguous503 ==
  /\ c.phase = "ambiguous"
  /\ c' = [c EXCEPT !.active = FALSE, !.reason = "retry-http-503", !.phase = "ended"]
  /\ a' = [a EXCEPT !.ambiguous = TRUE]
  /\ UNCHANGED s
Interrupt ==
  /\ Scenario \in {"interrupt", "ambiguous"} /\ c.active
  /\ c.phase \in {"wait", "barrier", "cas", "pending", "ambiguous", "observe"}
  /\ \E reason \in StopReasons :
       c' = [c EXCEPT !.active = FALSE, !.reason = reason,
             !.binding = IF reason \in {"context", "session", "account", "peer", "raw"}
                         THEN [Binding EXCEPT ![1] = reason] ELSE @]
  /\ UNCHANGED <<s,a>>
Expire ==
  /\ c.active /\ c.now >= Budget
  /\ c' = [c EXCEPT !.active = FALSE, !.reason = "deadline"]
  /\ UNCHANGED <<s,a>>
Exhaust ==
  /\ c.active /\ c.view = "failed" /\ c.retries >= MaxRetries /\ Bug # "budget"
  /\ c' = [c EXCEPT !.active = FALSE, !.reason = "retry-budget", !.phase = "ended"]
  /\ UNCHANGED <<s,a>>
Tick ==
  /\ c.now < Budget
  /\ c' = [c EXCEPT !.now = @ + 1]
  /\ UNCHANGED <<s,a>>
\* Healthy scheduler consumes time only to cross a required absolute barrier.
\* Weak fairness alone does not impose any real-time bound on HTTP/SDK work.
HealthyTick ==
  /\ ((c.phase = "wait" /\ c.now < c.until) \/ (s.state = "queued" /\ c.now < s.accountUntil))
  /\ Tick
ContinueSuffix ==
  /\ c.uiSent /\ ~c.suffix
  /\ ((Healthy /\ c.confirmed) \/ Bug = "background-continue")
  /\ c' = [c EXCEPT !.suffix = TRUE]
  /\ a' = [a EXCEPT !.badContinue = (@ \/ ~Healthy \/ ~c.confirmed)]
  /\ UNCHANGED s
ContinueImages ==
  /\ c.suffix /\ ~c.images /\ Healthy /\ c.confirmed
  /\ c' = [c EXCEPT !.images = TRUE]
  /\ UNCHANGED <<s,a>>
ReplayPrefix ==
  /\ Bug = "prefix" /\ c.phase = "wait" /\ c.prefixCalls = 1
  /\ c' = [c EXCEPT !.prefixCalls = 2]
  /\ UNCHANGED <<s,a>>

CoreNext == FirstAck \/ OriginalSDK \/ Rate84 \/ OtherFailure \/ Ack \/ Observe
            \/ WaitReady \/ ReleaseOtherTask \/ NewAccountRate \/ FutureRetryAt
            \/ BarrierRead \/ AutoRetry \/ ContenderCAS \/ ServerCAS \/ DuplicateClaim
            \/ RetrySDK \/ SDKRejected \/ MixedStop \/ AdversarialFailedView
            \/ Ambiguous503 \/ Interrupt \/ Expire \/ Exhaust
            \/ ContinueSuffix \/ ContinueImages \/ ReplayPrefix
Next == CoreNext \/ Tick
Spec == Init /\ [][Next]_vars
Fairness == WF_vars(FirstAck) /\ WF_vars(OriginalSDK) /\ WF_vars(Rate84)
            /\ WF_vars(Ack) /\ WF_vars(Observe) /\ WF_vars(WaitReady)
            /\ WF_vars(BarrierRead) /\ WF_vars(AutoRetry) /\ WF_vars(ServerCAS)
            /\ WF_vars(RetrySDK) /\ WF_vars(SDKRejected) /\ WF_vars(Ambiguous503) /\ WF_vars(Expire)
            /\ WF_vars(Exhaust) /\ WF_vars(ContinueSuffix) /\ WF_vars(ContinueImages)
HealthySpec == Init /\ [][CoreNext \/ HealthyTick]_vars /\ Fairness /\ WF_vars(HealthyTick)
TimedSpec == Spec /\ Fairness /\ WF_vars(Tick)

TypeOK == /\ s.state \in {"none", "sending", "queued", "failed", "unknown", "sent"}
          /\ s.version \in 0..12 /\ s.calls \in 0..(MaxRetries + 2)
          /\ c.now \in 0..Budget /\ c.retries \in 0..(MaxRetries + 1)
          /\ c.used \subseteq 0..12 /\ c.active \in BOOLEAN
          /\ c.requestVersion \in 0..12 /\ c.requestEnvelope \in 0..12
RequestEnvelope == c.requestVersion = c.requestEnvelope /\ ~a.badEnvelope /\ ~a.staleAccepted
StickyInactive == a.mixedStopped =>
                    (~c.active /\ c.retries = a.stopRetries /\ s.claims = a.stopClaims /\ ~c.suffix /\ ~c.images)
AutoContract == ~a.badAuto
SameIdentity == ~a.badIdentity
Bounded == ~a.badBudget /\ c.retries <= MaxRetries
AbsoluteCooldown == ~a.badCooldown
NoEarlySDK == ~a.badSDK
NoEarlyRetry == ~a.badRetryBarrier
SingleCASWinner == \A v \in 0..12 : s.claims[v] <= 1
NoBlindConflict == a.conflict => c.retries <= Cardinality(c.used)
PrefixNeverReplayed == c.prefixCalls = 1
Confirmed == c.uiSent => s.ack
Continuation == ~a.badContinue
EventuallySent == <>c.uiSent
EventuallyImages == <>c.images
EventuallyStops == <>~c.active

WNormal == ~(c.images /\ s.calls = 1 /\ c.retries = 0)
WRate == ~(c.images /\ s.rateEvents = 1 /\ c.retries = 1 /\ s.calls = 2)
WRepeated == ~(~c.active /\ c.reason = "retry-budget" /\ c.retries = MaxRetries /\ s.rateEvents = MaxRetries + 1)
WLate == ~(c.suffix /\ a.late /\ c.retries = 0 /\ s.calls = 1)
WAmbiguous == ~(a.ambiguous /\ a.ackAfterAmbiguous /\ a.background /\ c.uiSent /\ ~c.active /\ ~c.suffix /\ c.retries = 1)
WAmbiguousAgain == ~(a.rateAfterAmbiguous /\ s.rateEvents = 2 /\ a.background /\ c.uiSent /\ ~c.active /\ ~c.suffix /\ c.retries = 1)
WRace == ~(a.contender /\ a.conflict /\ c.suffix /\ c.retries = 1 /\ s.calls = 2)
WExtension == ~(a.waitExtension /\ a.sdkExtension /\ a.released /\ a.blocked /\ c.suffix
                /\ c.retries = 2 /\ s.calls = 2 /\ a.rejectedCalls = 1 /\ s.rateEvents = 2)
WSDKRejected == ~(a.sdkExtension /\ a.blocked /\ c.suffix /\ c.retries = 2
                  /\ s.calls = 2 /\ a.rejectedCalls = 1 /\ s.rateEvents = 2)
WRequestRace == ~(a.contender /\ a.blocked /\ a.conflict /\ c.phase = "observe"
                  /\ c.requestVersion = 2 /\ c.requestEnvelope = 2 /\ c.version = 4
                  /\ s.state = "failed" /\ s.version = 4 /\ s.claims[2] = 1 /\ s.claims[4] = 0)
WMixed == ~(a.mixedStopped /\ a.laterFailed /\ a.observedLaterFailed /\ a.background
            /\ c.uiSent /\ ~c.active /\ ~c.suffix /\ ~c.images /\ c.retries = a.stopRetries
            /\ s.claims = a.stopClaims /\ c.version > 2)
WStale == ~(a.repeated /\ c.suffix /\ c.until = 1)
WFuture == ~(a.future /\ c.suffix /\ c.until = 2)
WBackground == ~(a.background /\ c.uiSent /\ ~c.active /\ ~c.suffix /\ c.retries = 0)
WStopped == ~(~c.active /\ c.reason \in StopReasons /\ c.phase = "cas" /\ c.retries = 0)
WReadError == ~(a.background /\ c.uiSent /\ ~c.suffix /\ c.reason = "read-error")
WDeadline == ~(c.reason = "deadline" /\ c.uiSent /\ ~c.suffix)
=============================================================================
