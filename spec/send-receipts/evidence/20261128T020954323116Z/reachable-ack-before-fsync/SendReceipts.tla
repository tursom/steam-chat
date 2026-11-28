--------------------------- MODULE SendReceipts ---------------------------
EXTENDS Naturals, TLC

CONSTANT Variant
VARIABLES srv, disk, facts, ui
vars == <<srv, disk, facts, ui>>

None == "none"
Receipt == [operationId |-> "op1", owner |-> "user1",
            sessionHash |-> "hash1", account |-> "account1", peer |-> "peer1",
            item |-> "explicit-history-item1", state |-> "sent"]
EmptyReceipt == [operationId |-> None, owner |-> None, sessionHash |-> None,
                 account |-> None, peer |-> None, item |-> None, state |-> None]
Scopes == {"good", "user", "session", "account", "grant", "peerGrant", "id"}
Paths == {"upload", "prepare", "start", "retry", "replacement"}
BypassVariants == [upload |-> "bypass-upload", prepare |-> "bypass-prepare",
                   start |-> "bypass-start", retry |-> "bypass-retry",
                   replacement |-> "bypass-replacement"]
EmptyReply == [kind |-> None, scope |-> "good", context |-> 1, version |-> 1]
InitialServer == [live |-> TRUE, mem |-> "prepared", ack |-> FALSE,
                  staged |-> FALSE, write |-> "idle", loaded |-> TRUE]
InitialFacts == [attempts |-> 0, delivered |-> FALSE, acked |-> FALSE,
                losses |-> 0, lossKind |-> None, lostStaged |-> FALSE,
                lostDurable |-> FALSE, writeFailed |-> FALSE,
                claimedDurable |-> FALSE, badReplay |-> FALSE,
                retryFromWriteFailure |-> FALSE, restoredExecutable |-> FALSE,
                leaked |-> FALSE, badBinding |-> FALSE, errorFlattened |-> FALSE,
                readErrorExecution |-> FALSE, inferred |-> FALSE,
                regressed |-> FALSE, wrongContext |-> FALSE, grant |-> TRUE]
InitialUI == [state |-> "unknown", version |-> 9, context |-> 1,
              pending |-> EmptyReply, accepted |-> FALSE, delayed |-> FALSE]

Init == /\ srv = InitialServer
        /\ disk = [slot |-> EmptyReceipt, queue |-> None]
        /\ facts = InitialFacts
        /\ ui = InitialUI

Queue == /\ srv.live /\ srv.mem = "prepared"
         /\ srv' = [srv EXCEPT !.mem = "queued"]
         /\ UNCHANGED <<disk, facts, ui>>
Commit == /\ srv.live /\ srv.mem = "queued" /\ facts.attempts < 2
          /\ srv' = [srv EXCEPT !.mem = "committing"]
          /\ facts' = [facts EXCEPT !.attempts = @ + 1,
                       !.retryFromWriteFailure = @ \/ facts.writeFailed]
          /\ UNCHANGED <<disk, ui>>
SteamAccept == /\ srv.live /\ srv.mem \in {"committing", "unknown"} /\ ~facts.delivered
               /\ facts' = [facts EXCEPT !.delivered = TRUE]
               /\ UNCHANGED <<srv, disk, ui>>
CommitTimeout == /\ srv.live /\ srv.mem = "committing"
                 /\ srv' = [srv EXCEPT !.mem = "unknown"]
                 /\ UNCHANGED <<disk, facts, ui>>
\* Accept is the external effect; Ack is the later explicit HistoryItem callback.
Ack == /\ srv.live /\ srv.mem \in {"committing", "unknown"}
       /\ facts.delivered /\ ~facts.acked
       /\ srv' = [srv EXCEPT !.mem = "sent", !.ack = TRUE]
       /\ facts' = [facts EXCEPT !.acked = TRUE]
       /\ UNCHANGED <<disk, ui>>
StageSuccess == /\ Variant # "legacy" /\ srv.live /\ srv.ack
                /\ srv.write = "idle" /\ disk.slot = EmptyReceipt
                /\ srv' = [srv EXCEPT !.staged = TRUE, !.write = "pending"]
                /\ facts' = [facts EXCEPT !.claimedDurable =
                               @ \/ (Variant = "claim-before-fsync")]
                /\ UNCHANGED <<disk, ui>>
FsyncSuccess == /\ srv.live /\ srv.staged /\ srv.write = "pending"
                /\ disk.slot = EmptyReceipt /\ srv.ack
                /\ disk' = [disk EXCEPT !.slot =
                     IF Variant = "wrong-item" THEN [Receipt EXCEPT !.item = "other-item"]
                     ELSE IF Variant = "wrong-peer" THEN [Receipt EXCEPT !.peer = "peer2"]
                     ELSE Receipt]
                /\ srv' = [srv EXCEPT !.staged = FALSE, !.write = "done"]
                /\ facts' = [facts EXCEPT !.claimedDurable = TRUE]
                /\ UNCHANGED ui
WriteFailure == /\ srv.live /\ srv.staged /\ srv.write = "pending"
                /\ srv' = [srv EXCEPT !.staged = FALSE, !.write = "failed",
                      !.mem = IF Variant = "write-failure-retry" THEN "queued" ELSE @]
                /\ facts' = [facts EXCEPT !.writeFailed = TRUE]
                /\ UNCHANGED <<disk, ui>>
PersistPrepared == /\ Variant \in {"persist-queue", "persist-unknown"} /\ srv.live
                   /\ srv.mem \in {"prepared", "queued", "committing", "unknown"}
                   /\ (Variant # "persist-unknown" \/ srv.mem = "unknown")
                   /\ disk.queue = None
                   /\ disk' = [disk EXCEPT !.queue = srv.mem]
                   /\ UNCHANGED <<srv, facts, ui>>

\* Crash and fsync are independent transitions. Volatile staged bytes are lost.
Crash == /\ srv.live /\ facts.losses = 0
         /\ srv' = [InitialServer EXCEPT !.live = FALSE, !.mem = None,
                     !.loaded = FALSE]
         /\ facts' = [facts EXCEPT !.losses = 1,
                       !.lossKind = "crash", !.lostStaged = srv.staged,
                       !.lostDurable = (disk.slot = Receipt)]
         /\ UNCHANGED <<disk, ui>>
Restart == /\ ~srv.live
           /\ srv' = [srv EXCEPT !.live = TRUE]
           /\ UNCHANGED <<disk, facts, ui>>
LoadStore == /\ srv.live /\ ~srv.loaded
             /\ LET executable == (Variant = "restore-queue" /\ disk.slot # EmptyReceipt)
                                   \/ disk.queue # None
                IN /\ srv' = [srv EXCEPT !.loaded = TRUE,
                              !.mem = IF executable THEN "queued" ELSE None]
                   /\ facts' = [facts EXCEPT !.restoredExecutable = @ \/ executable]
             /\ UNCHANGED <<disk, ui>>
GC == /\ srv.live /\ srv.mem \in {"sent", "unknown", "prepared"} /\ facts.losses = 0
      /\ srv' = [InitialServer EXCEPT !.mem = None]
      /\ facts' = [facts EXCEPT !.losses = 1,
                    !.lossKind = "gc", !.lostStaged = srv.staged,
                    !.lostDurable = (disk.slot = Receipt)]
      /\ UNCHANGED <<disk, ui>>

StrictAllowed(q) == facts.grant /\ q \notin {"user", "session", "account", "grant", "peerGrant"}
Allowed(q) == (facts.grant \/ Variant = "skip-grant")
              /\ (q # "user" \/ Variant = "skip-user")
              /\ (q # "session" \/ Variant = "skip-session")
              /\ (q # "account" \/ Variant = "skip-account")
              /\ (q # "grant" \/ Variant = "skip-grant")
              /\ (q # "peerGrant" \/ Variant = "skip-peer-grant")
Lookup(q, io) == IF io = "error" THEN
                    IF Variant = "read-error-as-missing" THEN "missing" ELSE "error"
                ELSE IF disk.slot = EmptyReceipt \/ (q = "id" /\ Variant # "skip-id")
                     THEN "missing" ELSE "receipt"
ReplyKind(q, io) == IF ~Allowed(q) THEN "denied" ELSE Lookup(q, io)

Query(q, io) == /\ srv.live /\ srv.loaded /\ srv.mem = None
                /\ ui.pending.kind = None
                /\ LET kind == ReplyKind(q, io)
                   IN /\ ui' = [ui EXCEPT !.pending =
                                 [kind |-> kind, scope |-> q,
                                  context |-> ui.context, version |-> 1]]
                      /\ facts' = [facts EXCEPT
                           !.leaked = @ \/ (kind = "receipt" /\ ~StrictAllowed(q)),
                           !.badBinding = @ \/ (kind = "receipt" /\ q = "id"),
                           !.errorFlattened = @ \/ (Allowed(q) /\ io = "error"
                                                    /\ kind = "missing")]
                /\ UNCHANGED <<srv, disk>>
QueryGood == Query("good", "ok")
ApplyReply == /\ ui.pending.kind # None
              /\ LET valid == ui.pending.kind = "receipt"
                              /\ ui.pending.scope = "good"
                              /\ facts.grant
                              /\ (ui.pending.context = ui.context
                                   \/ Variant = "skip-ui-context")
                              /\ (Variant # "numeric-ui-version"
                                   \/ ui.pending.version > ui.version)
                 IN /\ ui' = [ui EXCEPT !.pending = EmptyReply,
                         !.state = IF valid THEN "sent" ELSE @,
                         !.accepted = @ \/ valid]
                    /\ facts' = [facts EXCEPT !.wrongContext = @ \/
                                 (valid /\ ui.pending.context # ui.context)]
              /\ UNCHANGED <<srv, disk>>
\* A delayed old operation/missing response must not downgrade a receipt terminal.
DelayedOldUI == /\ ui.state = "sent" /\ ~ui.delayed
                /\ ui' = [ui EXCEPT !.delayed = TRUE,
                    !.state = IF Variant = "downgrade-terminal" THEN "unknown" ELSE @]
                /\ facts' = [facts EXCEPT !.regressed = @ \/
                                         (Variant = "downgrade-terminal")]
                /\ UNCHANGED <<srv, disk>>
SwitchUIContext == /\ ui.context = 1 /\ ui.state = "unknown"
                   /\ ui' = [ui EXCEPT !.context = 2]
                   /\ UNCHANGED <<srv, disk, facts>>
Revoke == /\ facts.grant
          /\ facts' = [facts EXCEPT !.grant = FALSE]
          /\ UNCHANGED <<srv, disk, ui>>

\* All executable entry points consult the receipt before reserving/loading/sending.
\* Absent receipt + explicit legacy upload/prepare may create a NEW attempt. This
\* is deliberately allowed: no durable identity exists in the pre-fsync window.
Replay(path, io, peerMatches) ==
    /\ srv.live /\ srv.loaded /\ srv.mem = None /\ facts.grant
    /\ facts.attempts < 2
    /\ LET lookup == Lookup("good", io)
           bypass == Variant = BypassVariants[path]
           execute == bypass \/ (lookup = "missing" /\ path \in {"upload", "prepare"})
       IN /\ facts' = [facts EXCEPT
                 !.attempts = IF execute THEN @ + 1 ELSE @,
                 !.badReplay = @ \/ (execute /\ disk.slot # EmptyReceipt),
                 !.readErrorExecution = @ \/ (execute /\ io = "error"),
                 !.errorFlattened = @ \/ (io = "error" /\ lookup = "missing"),
                 !.badBinding = @ \/ (lookup = "receipt" /\ ~peerMatches
                                        /\ Variant = "ignore-replay-peer")]
          /\ UNCHANGED <<srv, disk, ui>>
\* The history always also contains an unrelated, same-content image. It is not
\* linked to op1. This mutation invents the forbidden content-based association.
GuessByContent == /\ Variant = "content-guess" /\ disk.slot = EmptyReceipt
                  /\ ui.state = "unknown"
                  /\ ui' = [ui EXCEPT !.state = "sent", !.accepted = TRUE]
                  /\ facts' = [facts EXCEPT !.inferred = TRUE]
                  /\ UNCHANGED <<srv, disk>>

Next == Queue \/ Commit \/ CommitTimeout \/ SteamAccept \/ Ack \/ StageSuccess \/ FsyncSuccess
        \/ WriteFailure \/ PersistPrepared \/ Crash \/ Restart \/ LoadStore \/ GC
        \/ (\E q \in Scopes, io \in {"ok", "error"}: Query(q, io))
        \/ ApplyReply \/ DelayedOldUI \/ SwitchUIContext \/ Revoke
        \/ (\E p \in Paths, io \in {"ok", "error"}, peer \in BOOLEAN: Replay(p, io, peer))
        \/ GuessByContent
Spec == Init /\ [][Next]_vars

TypeOK == /\ srv.mem \in {None, "prepared", "queued", "committing", "unknown", "sent"}
          /\ srv.live \in BOOLEAN /\ srv.ack \in BOOLEAN /\ srv.staged \in BOOLEAN
          /\ srv.loaded \in BOOLEAN /\ srv.write \in {"idle", "pending", "done", "failed"}
          /\ disk.slot \in {EmptyReceipt, Receipt, [Receipt EXCEPT !.item = "other-item"],
                             [Receipt EXCEPT !.peer = "peer2"]}
          /\ disk.queue \in {None, "prepared", "queued", "committing", "unknown"}
          /\ facts.attempts \in 0..2 /\ facts.losses \in 0..1
          /\ facts.lossKind \in {None, "crash", "gc"}
          /\ (\A field \in {"delivered", "acked", "lostDurable", "lostStaged",
                 "writeFailed", "claimedDurable", "badReplay", "retryFromWriteFailure",
                 "restoredExecutable", "leaked", "badBinding", "errorFlattened",
                 "readErrorExecution", "inferred", "regressed", "wrongContext", "grant"}:
                 facts[field] \in BOOLEAN)
          /\ ui.state \in {"unknown", "sent"} /\ ui.context \in 1..2
          /\ ui.version = 9 /\ ui.accepted \in BOOLEAN /\ ui.delayed \in BOOLEAN
          /\ ui.pending.kind \in {None, "receipt", "missing", "error", "denied"}
          /\ ui.pending.scope \in Scopes /\ ui.pending.context \in 1..2
          /\ ui.pending.version = 1
ReceiptSound == disk.slot = EmptyReceipt \/ (disk.slot = Receipt /\ facts.acked /\ facts.delivered)
NoQueueOnDisk == disk.queue = None
DurabilityClaimSound == facts.claimedDurable => disk.slot = Receipt
NoExecutableRecovery == ~facts.restoredExecutable
NoReplayWithReceipt == ~facts.badReplay
NoAutomaticWriteRetry == ~facts.retryFromWriteFailure
ReadErrorsDistinct == ~facts.errorFlattened
NoExecutionOnReadError == ~facts.readErrorExecution
OwnerIsolation == ~facts.leaked
ResponseBinding == ~facts.badBinding
NoContentInference == ~facts.inferred
UITerminalStable == ~facts.regressed
UIContextIsolation == ~facts.wrongContext
Safety == TypeOK /\ ReceiptSound /\ NoQueueOnDisk /\ DurabilityClaimSound
          /\ NoExecutableRecovery /\ NoReplayWithReceipt
          /\ NoAutomaticWriteRetry /\ ReadErrorsDistinct /\ NoExecutionOnReadError
          /\ OwnerIsolation /\ ResponseBinding /\ NoContentInference
          /\ UITerminalStable /\ UIContextIsolation

\* Witness predicates are deliberately negated invariants: violation proves reachability.
NoLegacyLostSuccess == ~(facts.acked /\ facts.losses = 1 /\ srv.live
                         /\ srv.mem = None /\ disk.slot = EmptyReceipt
                         /\ ui.pending.kind = "missing" /\ ui.pending.scope = "good"
                         /\ ui.state = "unknown")
NoLegacyCrashLoss == NoLegacyLostSuccess \/ facts.lossKind # "crash"
NoLegacyGCLoss == NoLegacyLostSuccess \/ facts.lossKind # "gc"
NoUnackedDeliveryLoss == ~(facts.delivered /\ ~facts.acked /\ facts.losses = 1
                           /\ srv.live /\ ui.pending.kind = "missing")
NoAckBeforeFsyncLoss == ~(facts.acked /\ facts.losses = 1 /\ disk.slot = EmptyReceipt
                         /\ srv.live /\ ui.pending.kind = "missing")
NoStagedCrashLoss == NoAckBeforeFsyncLoss \/ ~facts.lostStaged \/ facts.lossKind # "crash"
NoRecoveredSuccess == ~(facts.lostDurable /\ ui.state = "sent" /\ ui.accepted)
NoRecoveredAfterCrash == NoRecoveredSuccess \/ facts.lossKind # "crash"
NoRecoveredAfterGC == NoRecoveredSuccess \/ facts.lossKind # "gc"
NoMissingReceiptDuplicate == ~(facts.delivered /\ facts.losses = 1
                               /\ disk.slot = EmptyReceipt /\ facts.attempts = 2)
NoReadError == ~(ui.pending.kind = "error")
NoWriteFailureUnknown == ~(facts.writeFailed /\ facts.losses = 1
                           /\ ui.pending.kind = "missing")

\* Independent, smaller liveness check starts strictly AFTER successful fsync
\* and loss of volatile state. No additional crash/revoke/context switch/read
\* failure occurs; fair polling and apply, plus fair restart/load, are explicit.
RecoveryInit == /\ srv = [InitialServer EXCEPT !.live = FALSE, !.mem = None, !.loaded = FALSE]
                /\ disk = [slot |-> Receipt, queue |-> None]
                /\ facts = [InitialFacts EXCEPT !.attempts = 1, !.delivered = TRUE,
                      !.acked = TRUE, !.losses = 1, !.lostDurable = TRUE,
                      !.lossKind = "crash",
                      !.claimedDurable = TRUE]
                /\ ui = InitialUI
RecoveryNext == Restart \/ LoadStore \/ QueryGood \/ ApplyReply \/ DelayedOldUI
RecoverySpec == RecoveryInit /\ [][RecoveryNext]_vars
                /\ WF_vars(Restart) /\ WF_vars(LoadStore)
                /\ WF_vars(QueryGood) /\ WF_vars(ApplyReply) /\ WF_vars(DelayedOldUI)
DurableRecovery == <> (ui.state = "sent" /\ ui.accepted)
=============================================================================
