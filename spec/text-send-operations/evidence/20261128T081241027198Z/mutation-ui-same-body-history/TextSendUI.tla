--------------------------- MODULE TextSendUI ---------------------------
EXTENDS Naturals, FiniteSets, TLC
CONSTANT Variant
Segments == 1..2
None == "none"
EmptyReply == [id |-> 1, kind |-> None, scope |-> "same", context |-> 1, version |-> 1]
VARIABLES status, calls, confirmed, cleared, active, context, pending,
          recovering, manualContinue, bad
vars == <<status, calls, confirmed, cleared, active, context, pending,
          recovering, manualContinue, bad>>
Init == /\ status = [s \in Segments |-> "idle"]
        /\ calls = [s \in Segments |-> 0] /\ confirmed = {} /\ cleared = {}
        /\ active = FALSE /\ context = 1 /\ pending = EmptyReply
        /\ recovering = FALSE /\ manualContinue = FALSE /\ bad = None

Begin == /\ status[1] = "idle" /\ context = 1
         /\ status' = [status EXCEPT ![1] = "waiting"]
         /\ calls' = [calls EXCEPT ![1] = 1] /\ active' = TRUE
         /\ UNCHANGED <<confirmed, cleared, context, pending, recovering, manualContinue, bad>>
Confirm(s) == /\ calls[s] = 1 /\ s \notin confirmed
              /\ confirmed' = confirmed \cup {s}
              /\ UNCHANGED <<status, calls, cleared, active, context, pending,
                              recovering, manualContinue, bad>>
LoseReply == /\ status[1] \in {"waiting", "unknown"} /\ ~recovering
             /\ recovering' = TRUE /\ active' = FALSE
             /\ status' = [status EXCEPT ![1] = "unknown"]
             /\ UNCHANGED <<calls, confirmed, cleared, context, pending, manualContinue, bad>>
Poll(s, kind, scope) ==
    /\ calls[s] = 1 /\ pending.kind = None
    /\ (kind # "sent" \/ s \in confirmed)
    /\ pending' = [id |-> s, kind |-> kind, scope |-> scope, context |-> context, version |-> 1]
    /\ UNCHANGED <<status, calls, confirmed, cleared, active, context,
                    recovering, manualContinue, bad>>
Apply ==
    /\ pending.kind # None
    /\ LET matching == (pending.scope = "same" \/ Variant = "skip-ui-binding")
                        /\ ((pending.context = context /\ context = 1) \/ Variant = "skip-ui-context")
           \* Local version 9 cannot veto durable success version 1.
           valid == matching /\ pending.kind = "sent"
                    /\ (Variant # "numeric-version" \/ pending.version > 9)
           regresses == Variant = "downgrade-sent" /\ matching
                        /\ status[pending.id] = "sent" /\ pending.kind # "sent"
           pauses == matching /\ pending.kind # "sent" /\ status[pending.id] # "sent"
       IN /\ status' = IF valid THEN [status EXCEPT ![pending.id] = "sent"]
                       ELSE IF regresses \/ pauses THEN [status EXCEPT ![pending.id] = "unknown"] ELSE status
          /\ cleared' = IF valid THEN cleared \cup {pending.id} ELSE cleared
          /\ active' = IF pauses THEN (Variant = "ignore-unknown-pause" /\ active)
                        ELSE IF valid /\ recovering /\ ~manualContinue
                             THEN Variant = "resume-after-get" ELSE active
          /\ recovering' = (recovering \/ pauses)
          /\ bad' = IF valid /\ (pending.scope # "same" \/ pending.context # context \/ context # 1) THEN "ui-binding"
                    ELSE IF regresses THEN "regression" ELSE bad
    /\ pending' = EmptyReply
    /\ UNCHANGED <<calls, confirmed, context, manualContinue>>

SwitchContext ==
    /\ context = 1 /\ context' = 2
    /\ active' = IF Variant = "batch-context" THEN active ELSE FALSE
    /\ UNCHANGED <<status, calls, confirmed, cleared, pending, recovering, manualContinue, bad>>
NextSegment ==
    /\ calls[1] = 1 /\ calls[2] = 0
    /\ (active \/ (Variant = "advance-unknown" /\ status[1] = "unknown"))
    /\ (status[1] = "sent" \/ (Variant = "advance-unknown" /\ status[1] = "unknown"))
    /\ (context = 1 \/ Variant = "batch-context")
    /\ calls' = [calls EXCEPT ![2] = 1]
    /\ status' = [status EXCEPT ![2] = "waiting"]
    /\ bad' = IF status[1] # "sent" THEN "sequence"
              ELSE IF context # 1 THEN "batch-context"
              ELSE IF recovering /\ ~manualContinue THEN "background-resume" ELSE bad
    /\ UNCHANGED <<confirmed, cleared, active, context, pending, recovering, manualContinue>>
ContinueExplicitly ==
    /\ context = 1 /\ status[1] = "sent" /\ calls[2] = 0 /\ recovering /\ ~manualContinue
    /\ active' = TRUE /\ manualContinue' = TRUE
    /\ UNCHANGED <<status, calls, confirmed, cleared, context, pending, recovering, bad>>
\* Same-body history is deliberately unrelated to the operation.
HistoryGuess ==
    /\ Variant = "history-guess" /\ status[1] = "unknown" /\ 1 \notin confirmed
    /\ status' = [status EXCEPT ![1] = "sent"] /\ cleared' = cleared \cup {1}
    /\ UNCHANGED <<calls, confirmed, active, context, pending, recovering, manualContinue, bad>>
AutoReplay ==
    /\ Variant = "auto-replay" /\ recovering /\ status[1] = "unknown" /\ calls[1] = 1
    /\ calls' = [calls EXCEPT ![1] = 2]
    /\ UNCHANGED <<status, confirmed, cleared, active, context, pending, recovering, manualContinue, bad>>
Next == Begin \/ (\E s \in Segments: Confirm(s)) \/ LoseReply
        \/ (\E s \in Segments, k \in {"sent", "unknown", "missing", "error"},
              q \in {"same", "other-id", "other-account", "other-peer", "other-session"}: Poll(s, k, q))
        \/ Apply \/ SwitchContext \/ NextSegment \/ ContinueExplicitly \/ HistoryGuess \/ AutoReplay
Spec == Init /\ [][Next]_vars
TypeOK == /\ \A s \in Segments: status[s] \in {"idle", "waiting", "unknown", "sent"} /\ calls[s] \in 0..2
          /\ confirmed \subseteq Segments /\ cleared \subseteq Segments /\ context \in 1..2
ClearOnlyProvenSent == cleared \subseteq confirmed
UIBinding == bad # "ui-binding"
TerminalStable == bad # "regression"
SequenceSafety == bad # "sequence"
ContextPause == bad # "batch-context"
NoBackgroundResume == bad # "background-resume"
NoAutomaticReplay == \A s \in Segments: calls[s] <= 1
UnknownPauses == status[1] = "unknown" => ~active
Safety == TypeOK /\ ClearOnlyProvenSent /\ UIBinding /\ TerminalStable /\ SequenceSafety
          /\ ContextPause /\ NoBackgroundResume /\ NoAutomaticReplay /\ UnknownPauses
NoRecoveredClear == ~(recovering /\ 1 \in cleared /\ calls[2] = 0 /\ ~active /\ context = 1)
NoNormalContinuation == ~(calls[2] = 1 /\ ~recovering /\ status[1] = "sent")
NoExplicitContinuation == ~(calls[2] = 1 /\ recovering /\ manualContinue)

RecoveryInit == /\ status = [s \in Segments |-> IF s = 1 THEN "unknown" ELSE "idle"]
                /\ calls = [s \in Segments |-> IF s = 1 THEN 1 ELSE 0]
                /\ confirmed = {1} /\ cleared = {} /\ active = FALSE /\ context = 1
                /\ pending = EmptyReply /\ recovering = TRUE /\ manualContinue = FALSE /\ bad = None
GoodPoll == Poll(1, "sent", "same")
RecoveryNext == GoodPoll \/ Apply
RecoverySpec == RecoveryInit /\ [][RecoveryNext]_vars /\ WF_vars(GoodPoll) /\ WF_vars(Apply)
EventuallyClear == <> (1 \in cleared)
=============================================================================
