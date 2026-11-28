----------------------- MODULE TextSendOperations -----------------------
EXTENDS Naturals, FiniteSets, Sequences, TLC

CONSTANTS Variant, OperationCount
Ops == 1..OperationCount
None == "none"
PostScopes == {"good", "user", "session", "account", "peer", "rawText",
               "digest", "previousID", "format", "auth", "accountGrant", "peerGrant"}
GetScopes == {"good", "user", "session", "account", "peer", "auth",
              "accountGrant", "peerGrant", "otherID"}
Binding(o) == [operationId |-> o, userId |-> "u1", sessionHash |-> "h1",
               account |-> "a1", peer |-> "p1", rawText |-> "raw text",
               digest |-> "server-computed-digest", previousID |-> None]
\* fsynced is ghost evidence of a completed success FULL transaction.
EmptyDisk == [intent |-> FALSE, binding |-> None, success |-> FALSE, item |-> None, fsynced |-> FALSE]
EmptyMem == [state |-> "absent", attempt |-> 0, version |-> 0, write |-> "idle"]
EmptyReply == [id |-> 1, kind |-> None, scope |-> "good", hadIntent |-> FALSE,
               write |-> "idle", postReply |-> None]
VARIABLES disk, mem, calls, retries, accepted, acked, rejected,
          live, restarts, grant, postReply, lostReply, reply, crashPoint, bad
vars == <<disk, mem, calls, retries, accepted, acked, rejected,
          live, restarts, grant, postReply, lostReply, reply, crashPoint, bad>>

Init == /\ disk = [o \in Ops |-> EmptyDisk]
        /\ mem = [o \in Ops |-> EmptyMem]
        /\ calls = [o \in Ops |-> 0] /\ retries = [o \in Ops |-> 0]
        /\ accepted = {} /\ acked = {} /\ rejected = {}
        /\ live = TRUE /\ restarts = 0 /\ grant = TRUE
        /\ postReply = [o \in Ops |-> None]
        /\ lostReply = [o \in Ops |-> None]
        /\ reply = EmptyReply /\ crashPoint = [phase |-> None, calls |-> 0, replyLost |-> None] /\ bad = None

Matches(q) == q = "good" \/ Variant = "skip-" \o q
Authorized(q) == Matches(q) /\ (grant \/ Variant = "skip-revocation")

\* Atomic transaction commit is the FULL-durable linearization point. Before
\* this transition a crash has no row. Its failure cannot expose executable work.
Post(o, q, io) ==
    /\ live /\ mem[o].state # "blocked"
    \* Normalize the first valid binding; mismatches then target an existing ID.
    /\ (q \in {"good", "auth", "accountGrant", "peerGrant", "format"} \/ disk[o].intent)
    /\ LET allowed == Authorized(q)
           readable == io # "read-error" \/ Variant = "read-error-as-missing"
           exists == disk[o].intent /\ ~(io = "read-error" /\ Variant = "read-error-as-missing")
           commit == io # "write-error" /\ Variant # "legacy" /\ Variant # "late-intent"
           create == allowed /\ readable /\ ~exists
           replay == allowed /\ readable /\ exists /\ Variant = "replay-post" /\ calls[o] = 1
           executable == create /\ (commit \/ Variant \in {"legacy", "late-intent", "write-error-open"})
       IN /\ disk' = IF create /\ commit
                      THEN [disk EXCEPT ![o] = [EmptyDisk EXCEPT !.intent = TRUE, !.binding = Binding(o)]]
                      ELSE disk
          /\ mem' = IF executable \/ replay
                     THEN [mem EXCEPT ![o] = [EmptyMem EXCEPT !.state = "ready",
                                !.attempt = calls[o] + 1, !.version = 1]]
                     ELSE IF create /\ ~commit /\ io = "write-error"
                          THEN [mem EXCEPT ![o].state = "blocked"] ELSE mem
          /\ postReply' = IF executable \/ replay THEN [postReply EXCEPT ![o] = "pending"] ELSE postReply
          /\ bad' = IF allowed /\ (q # "good" \/ ~grant) THEN "post-isolation"
                    ELSE IF allowed /\ io = "read-error" /\ readable THEN "read-open"
                    ELSE IF executable /\ io = "write-error" THEN "write-open" ELSE bad
    /\ UNCHANGED <<calls, retries, accepted, acked, rejected, live, restarts,
                    grant, lostReply, reply, crashPoint>>

Submit(o) ==
    /\ live /\ mem[o].state = "ready" /\ calls[o] < 2 /\ grant
    /\ (disk[o].intent \/ Variant \in {"legacy", "late-intent", "write-error-open"})
    /\ mem' = [mem EXCEPT ![o].state = "sending"]
    /\ calls' = [calls EXCEPT ![o] = @ + 1]
    /\ UNCHANGED <<disk, retries, accepted, acked, rejected, live, restarts,
                    grant, postReply, lostReply, reply, crashPoint, bad>>

\* External acceptance may occur even after the server has died. The server
\* cannot read these ghost facts. A definite not_sent excludes later acceptance.
SteamAccept(o, a) ==
    /\ a \in 1..calls[o] /\ <<o, a>> \notin accepted \cup rejected
    /\ accepted' = accepted \cup {<<o, a>>}
    /\ UNCHANGED <<disk, mem, calls, retries, acked, rejected, live, restarts,
                    grant, postReply, lostReply, reply, crashPoint, bad>>

Ack(o) ==
    /\ live /\ mem[o].state \in {"sending", "unknown"}
    /\ mem[o].attempt > 0 /\ <<o, mem[o].attempt>> \in accepted
    /\ <<o, mem[o].attempt>> \notin acked
    /\ mem' = [mem EXCEPT ![o].state = "sent", ![o].version = @ + 1]
    /\ acked' = acked \cup {<<o, mem[o].attempt>>}
    /\ UNCHANGED <<disk, calls, retries, accepted, rejected, live, restarts,
                    grant, postReply, lostReply, reply, crashPoint, bad>>

Timeout(o) ==
    /\ live /\ mem[o].state = "sending"
    /\ mem' = [mem EXCEPT ![o].state = "unknown", ![o].version = @ + 1]
    /\ UNCHANGED <<disk, calls, retries, accepted, acked, rejected, live,
                    restarts, grant, postReply, lostReply, reply, crashPoint, bad>>

NotSent(o) ==
    /\ live /\ mem[o].state \in {"sending", "unknown"} /\ mem[o].attempt > 0
    /\ <<o, mem[o].attempt>> \notin accepted
    /\ rejected' = rejected \cup {<<o, mem[o].attempt>>}
    /\ mem' = [mem EXCEPT ![o].state = "failed", ![o].version = @ + 1]
    /\ UNCHANGED <<disk, calls, retries, accepted, acked, live, restarts,
                    grant, postReply, lostReply, reply, crashPoint, bad>>

Retry(o, expectedVersion, q, io) ==
    /\ live /\ disk[o].intent /\ ~disk[o].success /\ Authorized(q)
    /\ (io = "ok" \/ Variant = "retry-read-open")
    /\ retries[o] = 0 /\ calls[o] = 1
    /\ (mem[o].state = "failed" \/ (Variant = "retry-unknown" /\ mem[o].state = "unknown"))
    /\ (expectedVersion = mem[o].version \/ Variant = "skip-expected-version")
    /\ mem' = [mem EXCEPT ![o].state = "ready", ![o].attempt = 2, ![o].version = @ + 1]
    /\ retries' = [retries EXCEPT ![o] = @ + 1]
    /\ bad' = IF mem[o].state # "failed" THEN "unknown-retry"
              ELSE IF expectedVersion # mem[o].version THEN "retry-version"
              ELSE IF q # "good" \/ ~grant THEN "post-isolation"
              ELSE IF io # "ok" THEN "retry-read-open" ELSE bad
    /\ UNCHANGED <<disk, calls, accepted, acked, rejected, live, restarts,
                    grant, postReply, lostReply, reply, crashPoint>>

StageSuccess(o) ==
    /\ live /\ (mem[o].state = "sent" \/ (Variant = "success-without-ack" /\ mem[o].state = "sending"))
    /\ mem[o].write = "idle"
    /\ ~disk[o].success /\ Variant # "legacy"
    /\ mem' = [mem EXCEPT ![o].write = "pending"]
    /\ disk' = IF Variant = "success-before-fsync"
                THEN [disk EXCEPT ![o].success = TRUE, ![o].item = <<o, mem[o].attempt>>] ELSE disk
    /\ UNCHANGED <<calls, retries, accepted, acked, rejected, live,
                    restarts, grant, postReply, lostReply, reply, crashPoint, bad>>

FsyncSuccess(o) ==
    /\ live /\ mem[o].write = "pending"
    /\ disk' = [disk EXCEPT ![o].success = TRUE,
                    ![o].item = IF Variant = "wrong-item" THEN <<o, 0>> ELSE <<o, mem[o].attempt>>,
                    ![o].fsynced = TRUE]
    /\ mem' = [mem EXCEPT ![o].write = "done"]
    /\ UNCHANGED <<calls, retries, accepted, acked, rejected, live, restarts,
                    grant, postReply, lostReply, reply, crashPoint, bad>>

SuccessWriteError(o) ==
    /\ live /\ mem[o].write = "pending"
    /\ mem' = [mem EXCEPT ![o].write = "error",
                    ![o].state = IF Variant = "success-error-failed" THEN "failed" ELSE @]
    /\ UNCHANGED <<disk, calls, retries, accepted, acked, rejected, live,
                    restarts, grant, postReply, lostReply, reply, crashPoint, bad>>

Accept202(o) ==
    /\ postReply[o] = "pending"
    /\ postReply' = [postReply EXCEPT ![o] = "received"]
    /\ UNCHANGED <<disk, mem, calls, retries, accepted, acked, rejected, live,
                    restarts, grant, lostReply, reply, crashPoint, bad>>
Lose202(o) ==
    /\ postReply[o] = "pending"
    /\ postReply' = [postReply EXCEPT ![o] = "lost"]
    /\ lostReply' = [lostReply EXCEPT ![o] =
          IF \E a \in 1..2: <<o, a>> \in accepted THEN "after-accept" ELSE "before-accept"]
    /\ UNCHANGED <<disk, mem, calls, retries, accepted, acked, rejected, live,
                    restarts, grant, reply, crashPoint, bad>>

Point(o) == IF disk[o].success THEN "durable"
           ELSE IF mem[o].write = "pending" THEN "staged"
           ELSE IF mem[o].state = "sent" THEN "acked"
           ELSE IF \E a \in 1..2: <<o, a>> \in accepted THEN "accepted"
           ELSE mem[o].state
Crash ==
    /\ live /\ restarts = 0
    /\ live' = FALSE /\ restarts' = 1
    /\ crashPoint' = [phase |-> Point(1), calls |-> calls[1], replyLost |-> lostReply[1]]
    /\ mem' = [o \in Ops |-> EmptyMem]
    /\ reply' = EmptyReply
    /\ UNCHANGED <<disk, calls, retries, accepted, acked, rejected, grant,
                    postReply, lostReply, bad>>
Restart ==
    /\ ~live /\ live' = TRUE
    /\ mem' = [o \in Ops |-> [EmptyMem EXCEPT
           !.state = IF ~disk[o].intent THEN "absent"
                     ELSE IF disk[o].success THEN "sent"
                     ELSE IF Variant = "restore-queue" THEN "ready"
                     ELSE IF Variant = "restore-failed" THEN "failed" ELSE "unknown",
           !.version = IF disk[o].intent THEN 1 ELSE 0]]
    /\ bad' = IF Variant = "restore-queue" /\ \E o \in Ops: disk[o].intent /\ ~disk[o].success
              THEN "restore-executable"
              ELSE IF Variant = "restore-failed" /\ \E o \in Ops: disk[o].intent /\ ~disk[o].success
              THEN "restore-failed" ELSE bad
    /\ UNCHANGED <<disk, calls, retries, accepted, acked, rejected, restarts,
                    grant, postReply, lostReply, reply, crashPoint>>

Query(o, q, io) ==
    /\ live
    /\ LET allow == Authorized(q) \/ (q = "otherID" /\ grant)
           kind == IF ~allow THEN "denied"
                   ELSE IF io = "error" THEN
                        IF Variant = "get-error-missing" THEN "missing" ELSE "error"
                   ELSE IF q = "otherID" \/ ~disk[o].intent THEN "missing"
                   ELSE IF disk[o].success \/ mem[o].state = "sent" THEN "sent"
                   ELSE mem[o].state
       IN /\ reply' = [id |-> o, kind |-> kind, scope |-> q, hadIntent |-> disk[o].intent,
                        write |-> mem[o].write, postReply |-> postReply[o]]
          /\ bad' = IF kind \notin {"denied", "error", "missing"} /\ (q # "good" \/ ~grant)
                    THEN "get-isolation"
                    ELSE IF io = "error" /\ kind = "missing" THEN "get-read-open" ELSE bad
    /\ UNCHANGED <<disk, mem, calls, retries, accepted, acked, rejected, live,
                    restarts, grant, postReply, lostReply, crashPoint>>
Revoke == /\ grant /\ grant' = FALSE
          /\ UNCHANGED <<disk, mem, calls, retries, accepted, acked, rejected,
                          live, restarts, postReply, lostReply, reply, crashPoint, bad>>
RewriteIntent(o) ==
    /\ Variant = "rewrite-intent" /\ disk[o].intent
    /\ disk' = [disk EXCEPT ![o].binding.rawText = "different raw text"]
    /\ UNCHANGED <<mem, calls, retries, accepted, acked, rejected, live, restarts,
                    grant, postReply, lostReply, reply, crashPoint, bad>>

Next == (\E o \in Ops:
             (\E q \in PostScopes, io \in {"ok", "read-error", "write-error"}: Post(o, q, io))
             \/ Submit(o) \/ (\E a \in 1..2: SteamAccept(o, a)) \/ Ack(o) \/ Timeout(o) \/ NotSent(o)
             \/ (\E v \in 0..6, q \in GetScopes \ {"otherID"}, io \in {"ok", "error"}: Retry(o, v, q, io))
             \/ StageSuccess(o) \/ FsyncSuccess(o)
             \/ SuccessWriteError(o) \/ Accept202(o) \/ Lose202(o) \/ RewriteIntent(o)
             \/ (\E q \in GetScopes, io \in {"ok", "error"}: Query(o, q, io)))
        \/ Crash \/ Restart \/ Revoke
Spec == Init /\ [][Next]_vars

\* The two-operation cross-product checks interleaved commits and one restart;
\* the full fault/permission/retry matrix is exhaustively checked on one ID.
TwoNext == (\E o \in Ops: Post(o, "good", "ok") \/ Submit(o)
              \/ SteamAccept(o, 1) \/ Ack(o) \/ StageSuccess(o) \/ FsyncSuccess(o)
              \/ Query(o, "good", "ok")) \/ Crash \/ Restart
TwoOperationSpec == Init /\ [][TwoNext]_vars

\* The legacy counterexamples need only lost replies and restart, with healthy
\* disk/auth/network queries: do not let unrelated injected I/O faults explain them.
LegacyNext == (calls[1] < 2 /\ Post(1, "good", "ok")) \/ Submit(1)
              \/ (\E a \in 1..2: SteamAccept(1, a)) \/ Ack(1) \/ Timeout(1)
              \/ Lose202(1) \/ Crash \/ Restart \/ Query(1, "good", "ok")
LegacySpec == Init /\ [][LegacyNext]_vars

TypeOK == /\ DOMAIN disk = Ops /\ DOMAIN mem = Ops
          /\ live \in BOOLEAN /\ restarts \in 0..1 /\ grant \in BOOLEAN
          /\ accepted \subseteq (Ops \X (1..2)) /\ acked \subseteq accepted
          /\ rejected \subseteq (Ops \X (1..2))
          /\ \A o \in Ops:
                /\ calls[o] \in 0..2 /\ retries[o] \in 0..1
                /\ mem[o].state \in {"absent", "blocked", "ready", "sending", "unknown", "failed", "sent"}
                /\ mem[o].attempt \in 0..2 /\ mem[o].version \in 0..6
                /\ mem[o].write \in {"idle", "pending", "done", "error"}
                /\ disk[o].intent \in BOOLEAN /\ disk[o].success \in BOOLEAN
                /\ postReply[o] \in {None, "pending", "received", "lost"}
                /\ lostReply[o] \in {None, "before-accept", "after-accept"}
IntentBarrier == \A o \in Ops: calls[o] > 0 => disk[o].intent
ReadonlyIntent == \A o \in Ops: disk[o].intent => disk[o].binding = Binding(o)
ReplayAtMostOnce == \A o \in Ops: calls[o] <= 1 + retries[o]
NoImplicitDuplicate == \A o \in Ops: Cardinality({a \in 1..2: <<o, a>> \in accepted}) <= 1
RetryJustified == /\ bad \notin {"unknown-retry", "retry-version"}
                  /\ \A o \in Ops: retries[o] = 1 => <<o, 1>> \in rejected
FailureSound == \A o \in Ops: mem[o].state = "failed" => <<o, mem[o].attempt>> \in rejected
SuccessSound == \A o \in Ops:
                 /\ (disk[o].success => (disk[o].intent /\ disk[o].item \in acked))
                 /\ (mem[o].state = "sent" =>
                       (disk[o].success \/ <<o, mem[o].attempt>> \in acked))
NoExecutionRecovery == bad # "restore-executable"
NoFailedRecovery == bad # "restore-failed"
DurableSound == \A o \in Ops: disk[o].success => disk[o].fsynced
Isolation == bad \notin {"post-isolation", "get-isolation"}
FailClosed == bad \notin {"read-open", "write-open", "get-read-open", "retry-read-open"}
AcceptanceSound == accepted \cap rejected = {}
Safety == TypeOK /\ IntentBarrier /\ ReadonlyIntent /\ ReplayAtMostOnce /\ NoImplicitDuplicate
          /\ RetryJustified /\ FailureSound /\ SuccessSound /\ NoExecutionRecovery
          /\ NoFailedRecovery /\ DurableSound /\ Isolation /\ FailClosed /\ AcceptanceSound

\* Negated invariants: each expected violation is a nonempty reachability proof.
NoIntentBeforeSubmitCrash == ~(live /\ restarts = 1 /\ crashPoint.phase = "ready"
                               /\ disk[1].intent /\ mem[1].state = "unknown" /\ calls[1] = 0)
NoAcceptedWithoutAck == ~(live /\ restarts = 1 /\ crashPoint.phase = "accepted"
                         /\ <<1, 1>> \in accepted /\ acked = {} /\ mem[1].state = "unknown")
NoAckBeforeFsyncCrash == ~(live /\ restarts = 1 /\ crashPoint.phase = "acked"
                          /\ <<1, 1>> \in acked /\ ~disk[1].success /\ mem[1].state = "unknown")
NoStagedCrash == ~(live /\ restarts = 1 /\ crashPoint.phase = "staged" /\ mem[1].state = "unknown")
NoDurableRecovery == ~(live /\ restarts = 1 /\ crashPoint.phase = "durable"
                      /\ mem[1].state = "sent" /\ reply.kind = "sent" /\ reply.scope = "good")
NoWriteErrorSent == ~(mem[1].write = "error" /\ mem[1].state = "sent"
                     /\ ~disk[1].success /\ reply.kind = "sent" /\ reply.write = "error")
NoExplicitRetry == ~(calls[1] = 2 /\ retries[1] = 1 /\ <<1, 1>> \in rejected
                     /\ <<1, 2>> \in accepted)
NoFailedThenRestartUnknown == ~(live /\ restarts = 1 /\ crashPoint.phase = "failed"
                               /\ mem[1].state = "unknown" /\ calls[1] = 1)
NoIntentReadError == ~(disk[1].intent /\ reply.hadIntent /\ reply.kind = "error" /\ reply.scope = "good")
NoMissingBeforeBarrier == ~(reply.kind = "missing" /\ reply.scope = "good"
                           /\ ~disk[1].intent /\ calls[1] = 0)
No202BeforeSteam == ~(postReply[1] = "received" /\ disk[1].intent /\ calls[1] = 0)
NoLostBeforeAccept == ~(lostReply[1] = "before-accept" /\ calls[1] = 1
                       /\ <<1, 1>> \in accepted /\ mem[1].state = "unknown")
NoLostAfterAccept == ~(lostReply[1] = "after-accept" /\ <<1, 1>> \in acked
                      /\ reply.kind = "sent" /\ reply.scope = "good" /\ reply.postReply = "lost")
NoLegacyLostResult == ~(Variant = "legacy" /\ live /\ restarts = 1
                       /\ <<1, 1>> \in acked /\ crashPoint.replyLost = "after-accept"
                       /\ reply.kind = "missing" /\ reply.scope = "good")
NoLegacyDuplicate == ~(Variant = "legacy" /\ restarts = 1 /\ calls[1] = 2
                      /\ crashPoint.calls = 1 /\ crashPoint.phase \in {"accepted", "acked"}
                      /\ crashPoint.replyLost = "after-accept"
                      /\ <<1, 1>> \in accepted /\ <<1, 2>> \in accepted)
=============================================================================
