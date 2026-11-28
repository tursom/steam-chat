------------------------- MODULE ReplacementCAS -------------------------
EXTENDS Naturals, FiniteSets, TLC
CONSTANT Variant
Candidates == {"newA", "newB"}
None == "none"
VARIABLES replacementID, children, pending, result, parent, diskReadable, bad, contended, successes
vars == <<replacementID, children, pending, result, parent, diskReadable, bad, contended, successes>>
Init == /\ replacementID = None /\ children = {}
        /\ pending = [c \in Candidates |-> "idle"]
        /\ result = [c \in Candidates |-> None]
        /\ parent = "unknown" /\ diskReadable = TRUE /\ bad = None
        /\ contended = FALSE /\ successes = [c \in Candidates |-> 0]

\* Both requests can observe an empty pointer before either commits. This
\* deliberately models a racy application-level precheck, not a serialized GET.
ReadParent(c) ==
    /\ pending[c] = "idle"
    /\ pending' = [pending EXCEPT ![c] = IF ~diskReadable THEN "error"
                                         ELSE IF replacementID = None THEN "checked" ELSE "linked"]
    /\ contended' = (contended \/ (diskReadable /\ replacementID = None
                        /\ \E other \in Candidates \ {c}: pending[other] = "checked"))
    /\ UNCHANGED <<replacementID, children, result, parent, diskReadable, bad, successes>>

\* Child intent insertion AND parent CAS are one SQLite FULL transaction.
\* An injected failure on either side rolls back both effects.
Commit(c, io, scope) ==
    /\ pending[c] \in {"checked", "linked", "error"}
    /\ LET allowed == scope = "good" \/ Variant = "skip-parent-binding"
           readable == (diskReadable /\ pending[c] \in {"checked", "linked"}) \/ Variant = "cas-read-open"
           eligible == c \in children \/ parent = "unknown" \/ Variant = "replace-not-unknown"
           winner == replacementID = None \/ replacementID = c \/ Variant = "skip-cas"
           success == allowed /\ readable /\ eligible /\ winner /\ io = "ok"
       IN /\ replacementID' = IF success THEN c ELSE replacementID
          /\ children' = IF success THEN children \cup {c}
                         ELSE IF io = "write-error" /\ Variant = "split-transaction"
                              THEN children \cup {c} ELSE children
          /\ result' = [result EXCEPT ![c] = IF success THEN "202"
                        ELSE IF ~allowed THEN "denied"
                        ELSE IF ~readable THEN "read-error"
                        ELSE IF ~eligible THEN "parent-state"
                        ELSE IF ~winner THEN "conflict" ELSE "write-error"]
          /\ successes' = IF success /\ successes[c] < 2 THEN [successes EXCEPT ![c] = @ + 1] ELSE successes
          /\ bad' = IF success /\ scope # "good" THEN "binding"
                    ELSE IF success /\ ~readable THEN "read"
                    ELSE IF success /\ parent # "unknown" /\ c \notin children THEN "parent-state"
                    ELSE IF success /\ (~diskReadable \/ pending[c] = "error") THEN "read" ELSE bad
    /\ pending' = [pending EXCEPT ![c] = "idle"]
    /\ UNCHANGED <<parent, diskReadable, contended>>

ResolveParent == /\ parent = "unknown" /\ parent' = "sent"
                 /\ UNCHANGED <<replacementID, children, pending, result, diskReadable, bad, contended, successes>>
ReadError == /\ diskReadable /\ diskReadable' = FALSE
             /\ UNCHANGED <<replacementID, children, pending, result, parent, bad, contended, successes>>
Next == (\E c \in Candidates: ReadParent(c)
          \/ (\E io \in {"ok", "write-error"}, scope \in {"good", "wrong-session", "wrong-account", "wrong-peer", "wrong-user"}:
                Commit(c, io, scope))) \/ ResolveParent \/ ReadError
Spec == Init /\ [][Next]_vars

TypeOK == /\ replacementID \in Candidates \cup {None} /\ children \subseteq Candidates
          /\ parent \in {"unknown", "sent"} /\ diskReadable \in BOOLEAN
          /\ \A c \in Candidates: pending[c] \in {"idle", "checked", "linked", "error"}
CASUnique == Cardinality(children) <= 1
AtomicLink == children = (IF replacementID = None THEN {} ELSE {replacementID})
ParentBinding == bad # "binding"
ReadFailClosed == bad # "read"
UnknownParentOnly == bad # "parent-state"
Safety == TypeOK /\ CASUnique /\ AtomicLink /\ ParentBinding /\ ReadFailClosed /\ UnknownParentOnly
NoContendedWinner == ~(contended /\ pending["newA"] = "idle" /\ pending["newB"] = "idle"
                       /\ parent = "unknown" /\ diskReadable
                       /\ result["newA"] = "202" /\ result["newB"] = "conflict"
                       /\ replacementID = "newA" /\ children = {"newA"})
NoBothPrechecked == ~(pending["newA"] = "checked" /\ pending["newB"] = "checked")
NoReplacement == ~(replacementID = "newA" /\ result["newA"] = "202")
NoIdempotentDoubleClick == ~(successes["newA"] = 2 /\ children = {"newA"} /\ replacementID = "newA")
=============================================================================
