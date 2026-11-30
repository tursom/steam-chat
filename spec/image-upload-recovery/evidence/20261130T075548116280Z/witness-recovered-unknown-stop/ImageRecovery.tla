------------------------- MODULE ImageRecovery -------------------------
EXTENDS Naturals, TLC
CONSTANT Bug, Faults, PostBudget
VARIABLES origin, req, bytes, intent, live, receipt, calls, phase, answer,
          posts, errorsLeft, context, stopReason, badPost, crashed, collected,
          earlyMissing, concurrent, polls
vars == <<origin, req, bytes, intent, live, receipt, calls, phase, answer,
          posts, errorsLeft, context, stopReason, badPost, crashed, collected,
          earlyMissing, concurrent, polls>>
Origins == {"not-received","reading","delayed","lost-reply","prepared"}
Init == /\ origin \in Origins
        /\ req = [r \in 1..2 |-> IF r = 2 THEN "idle"
                    ELSE CASE origin = "not-received" -> "lost"
                           [] origin = "reading" -> "reading"
                           [] origin \in {"delayed","lost-reply"} -> "wire"
                           [] OTHER -> "done"]
        /\ bytes = (origin # "reading")
        /\ intent \in IF origin = "prepared" THEN BOOLEAN ELSE {FALSE}
        /\ live = IF origin = "prepared" THEN "prepared" ELSE "none"
        /\ receipt = FALSE /\ calls = 0
        /\ phase = IF origin = "lost-reply" THEN "await-post" ELSE "query"
        /\ answer = "none" /\ posts = 0 /\ errorsLeft = 2
        /\ context = "valid" /\ stopReason = "none" /\ badPost = FALSE
        /\ crashed = FALSE /\ collected = FALSE
        /\ earlyMissing = FALSE /\ concurrent = FALSE /\ polls = 0
ReadOriginal == /\ req[1] = "reading" /\ bytes' = TRUE
                /\ req' = [req EXCEPT ![1] = "wire"]
                /\ UNCHANGED <<origin,intent,live,receipt,calls,phase,answer,posts,
                               errorsLeft,context,stopReason,badPost,crashed,collected,earlyMissing,concurrent,polls>>
Arrive(r) == /\ req[r] = "wire" /\ req' = [req EXCEPT ![r] = "loading"]
             /\ UNCHANGED <<origin,bytes,intent,live,receipt,calls,phase,answer,posts,
                            errorsLeft,context,stopReason,badPost,crashed,collected,earlyMissing,concurrent,polls>>
Load(r) == /\ req[r] = "loading" /\ req' = [req EXCEPT ![r] = "ready"]
           /\ concurrent' = (concurrent \/ (req'[1] = "ready" /\ req'[2] = "ready"))
           /\ UNCHANGED <<origin,bytes,intent,live,receipt,calls,phase,answer,posts,
                          errorsLeft,context,stopReason,badPost,crashed,collected,earlyMissing,polls>>
Handle(r) == /\ req[r] = "ready" /\ req' = [req EXCEPT ![r] = "done"]
             /\ intent' = TRUE
             /\ live' = IF ~intent \/ live = "prepared" THEN "queued" ELSE live
             /\ UNCHANGED <<origin,bytes,receipt,calls,phase,answer,posts,errorsLeft,
                            context,stopReason,badPost,crashed,collected,earlyMissing,concurrent,polls>>
LoseReply == /\ origin = "lost-reply" /\ req[1] = "done" /\ phase = "await-post"
             /\ phase' = "query"
             /\ UNCHANGED <<origin,req,bytes,intent,live,receipt,calls,answer,posts,errorsLeft,
                            context,stopReason,badPost,crashed,collected,earlyMissing,concurrent,polls>>
Invoke == /\ live = "queued" /\ calls < 2 /\ live' = "sending" /\ calls' = calls + 1
          /\ UNCHANGED <<origin,req,bytes,intent,receipt,phase,answer,posts,errorsLeft,
                         context,stopReason,badPost,crashed,collected,earlyMissing,concurrent,polls>>
Ack == /\ live = "sending" /\ live' = "sent"
       /\ UNCHANGED <<origin,req,bytes,intent,receipt,calls,phase,answer,posts,errorsLeft,
                      context,stopReason,badPost,crashed,collected,earlyMissing,concurrent,polls>>
Save == /\ live = "sent" /\ ~receipt /\ receipt' = TRUE
        /\ UNCHANGED <<origin,req,bytes,intent,live,calls,phase,answer,posts,errorsLeft,
                       context,stopReason,badPost,crashed,collected,earlyMissing,concurrent,polls>>
View == IF receipt \/ live = "sent" THEN "sent"
        ELSE IF live # "none" THEN live
        ELSE IF intent THEN "recovered-unknown" ELSE "missing404"
Get == /\ phase = "query" /\ phase' = "apply"
       /\ answer' \in IF View = "missing404" THEN {"missing404","missing410"} ELSE {View}
       /\ earlyMissing' = (earlyMissing \/ (answer' = "missing410" /\ req[1] \in {"reading","wire","loading","ready"}))
       /\ polls' = IF polls < 3 THEN polls + 1 ELSE polls
       /\ UNCHANGED <<origin,req,bytes,intent,live,receipt,calls,posts,errorsLeft,
                      context,stopReason,badPost,crashed,collected,concurrent>>
GetError == /\ Faults /\ phase = "query" /\ phase' = "apply" /\ answer' = "error503"
            /\ UNCHANGED <<origin,req,bytes,intent,live,receipt,calls,posts,errorsLeft,
                           context,stopReason,badPost,crashed,collected,earlyMissing,concurrent,polls>>
AutoCandidate == answer \in {"missing404","missing410","prepared"}
                 \/ (Bug = "error-missing" /\ answer = "error503")
                 \/ (Bug = "unknown-auto" /\ answer = "recovered-unknown")
                 \/ (Bug = "active-repost" /\ answer \in {"queued","sending","sent"})
Apply == /\ phase = "apply"
         /\ phase' = CASE context # "valid" /\ Bug # "context" -> "stop"
                        [] AutoCandidate /\ (posts < PostBudget \/ (Bug = "budget" /\ posts < 2)) -> "post"
                        [] answer = "sent" -> "sent"
                        [] answer \in {"unknown","recovered-unknown"} -> "stop"
                        [] answer = "error503" /\ errorsLeft = 0 -> "stop"
                        [] Bug = "finite-polls" /\ polls = 3 -> "stop"
                        [] OTHER -> "query"
         /\ errorsLeft' = IF answer = "error503" /\ errorsLeft > 0 THEN errorsLeft - 1 ELSE errorsLeft
         /\ stopReason' = IF phase' = "stop" THEN answer ELSE stopReason
         /\ UNCHANGED <<origin,req,bytes,intent,live,receipt,calls,answer,posts,context,
                        badPost,crashed,collected,earlyMissing,concurrent,polls>>
AutoPost == /\ phase = "post" /\ bytes
            /\ (context = "valid" \/ Bug = "context")
            /\ (posts < PostBudget \/ (Bug = "budget" /\ posts < 2))
            /\ req[2] \in {"idle","done","lost"}
            /\ req' = [req EXCEPT ![2] = "wire"] /\ posts' = posts + 1 /\ phase' = "query"
            /\ badPost' = (badPost \/ context # "valid" \/ answer \notin {"missing404","missing410","prepared"})
            /\ UNCHANGED <<origin,bytes,intent,live,receipt,calls,answer,errorsLeft,
                           context,stopReason,crashed,collected,earlyMissing,concurrent,polls>>
StopChanged == /\ phase = "post" /\ context # "valid" /\ Bug # "context"
               /\ phase' = "stop" /\ stopReason' = context
               /\ UNCHANGED <<origin,req,bytes,intent,live,receipt,calls,answer,posts,errorsLeft,
                              context,badPost,crashed,collected,earlyMissing,concurrent,polls>>
ChangeContext == /\ Faults /\ context = "valid" /\ context' \in {"context","account","cancel"}
                 /\ UNCHANGED <<origin,req,bytes,intent,live,receipt,calls,phase,answer,posts,
                                errorsLeft,stopReason,badPost,crashed,collected,earlyMissing,concurrent,polls>>
Crash == /\ Faults /\ ~crashed /\ crashed' = TRUE /\ live' = "none"
         /\ req' = [r \in 1..2 |-> IF req[r] \in {"loading","ready"} THEN "done" ELSE req[r]]
         /\ UNCHANGED <<origin,bytes,intent,receipt,calls,phase,answer,posts,errorsLeft,
                        context,stopReason,badPost,collected,earlyMissing,concurrent,polls>>
GC == /\ Faults /\ ~collected
      /\ (live \in {"prepared","unknown"} \/ (live = "sent" /\ receipt))
      /\ collected' = TRUE /\ live' = "none"
      /\ UNCHANGED <<origin,req,bytes,intent,receipt,calls,phase,answer,posts,errorsLeft,
                     context,stopReason,badPost,crashed,earlyMissing,concurrent,polls>>
Unknown == /\ Faults /\ live = "sending" /\ live' = "unknown"
           /\ UNCHANGED <<origin,req,bytes,intent,receipt,calls,phase,answer,posts,errorsLeft,
                          context,stopReason,badPost,crashed,collected,earlyMissing,concurrent,polls>>
DropReplay == /\ Faults /\ req[2] = "wire" /\ req' = [req EXCEPT ![2] = "lost"]
              /\ UNCHANGED <<origin,bytes,intent,live,receipt,calls,phase,answer,posts,errorsLeft,
                             context,stopReason,badPost,crashed,collected,earlyMissing,concurrent,polls>>
HealthyNext == ReadOriginal \/ (\E r \in 1..2 : Arrive(r) \/ Load(r) \/ Handle(r))
               \/ LoseReply \/ Invoke \/ Ack \/ Save \/ Get \/ Apply \/ AutoPost \/ StopChanged
Next == HealthyNext \/ GetError \/ ChangeContext \/ Crash \/ GC \/ Unknown \/ DropReplay
Spec == Init /\ [][Next]_vars
Fairness == WF_vars(ReadOriginal) /\ (\A r \in 1..2 : WF_vars(Arrive(r)) /\ WF_vars(Load(r)) /\ WF_vars(Handle(r)))
            /\ WF_vars(LoseReply) /\ WF_vars(Invoke) /\ WF_vars(Ack) /\ WF_vars(Get) /\ WF_vars(Apply) /\ WF_vars(AutoPost)
HealthySpec == Init /\ [][HealthyNext]_vars /\ Fairness
\* Exactly one transient replay loss, followed by a fault-free fair suffix.
ExhaustionInit == Init /\ origin = "not-received"
ExhaustionSpec == ExhaustionInit /\ [][HealthyNext \/ DropReplay]_vars /\ Fairness
AtMostOnce == calls <= 1
SafeAutoPost == ~badPost
BudgetBound == posts <= PostBudget
ConfirmedSent == phase = "sent" => calls = 1
EventuallySent == <> (phase = "sent")
WLostRecovered == ~(origin = "not-received" /\ posts = 1 /\ phase = "sent" /\ calls = 1)
WReplyRecovered == ~(origin = "lost-reply" /\ posts = 0 /\ phase = "sent" /\ calls = 1)
WEarlyMissingConcurrent == ~(earlyMissing /\ concurrent /\ posts = 1 /\ phase = "sent" /\ calls = 1)
WPreparedRecovered == ~(origin = "prepared" /\ posts = 1 /\ phase = "sent" /\ calls = 1)
WUnknownStops == ~(answer = "recovered-unknown" /\ phase = "stop" /\ calls = 1 /\ posts = 0)
WContextStops == ~(context # "valid" /\ phase = "stop" /\ stopReason = context /\ posts = 0
                   /\ answer \in {"missing404","missing410","prepared"})
=============================================================================
