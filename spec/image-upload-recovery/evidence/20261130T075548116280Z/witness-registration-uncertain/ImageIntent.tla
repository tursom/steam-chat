-------------------------- MODULE ImageIntent --------------------------
EXTENDS Naturals, Sequences, TLC
CONSTANT Bug, Faults
VARIABLES req, payload, intent, bound, live, receipt, calls, callPayload,
          crashed, collected, writeResult, readResult, badBinding, snapshot
vars == <<req, payload, intent, bound, live, receipt, calls, callPayload,
          crashed, collected, writeResult, readResult, badBinding, snapshot>>
Requests == 1..2
Canonical == <<0,0,0,0,0,0,0>>
Bindings == {Canonical} \cup {[Canonical EXCEPT ![i] = 1] : i \in 1..7}
Init == /\ req = [r \in Requests |-> "wire"]
        /\ payload \in {[r \in Requests |-> IF r = 1 THEN Canonical ELSE b] : b \in IF Faults THEN Bindings ELSE {Canonical}}
        /\ intent = FALSE /\ bound = Canonical /\ live = "none"
        /\ receipt = FALSE /\ calls = 0 /\ callPayload = Canonical
        /\ crashed = FALSE /\ collected = FALSE
        /\ writeResult = "none" /\ readResult = "none"
        /\ badBinding = FALSE /\ snapshot = "none"
Arrive(r) == /\ req[r] = "wire" /\ req' = [req EXCEPT ![r] = "loading"]
             /\ UNCHANGED <<payload,intent,bound,live,receipt,calls,callPayload,
                            crashed,collected,writeResult,readResult,badBinding,snapshot>>
Load(r) == /\ req[r] = "loading" /\ req' = [req EXCEPT ![r] = "ready"]
           /\ UNCHANGED <<payload,intent,bound,live,receipt,calls,callPayload,
                          crashed,collected,writeResult,readResult,badBinding,snapshot>>
Matches(r) == payload[r] = bound \/ Bug = "binding"
              \/ (Bug = "digest" /\ \A i \in 1..6 : payload[r][i] = bound[i])
\* Lookup, FULL registration, and manager.start(queue) are one synchronous section.
Post(r) == /\ req[r] \in {"ready","won"}
           /\ (Bug # "split-start" \/ req[r] = "won")
           /\ req' = [req EXCEPT ![r] = "done"]
           /\ IF ~intent \/ req[r] = "won"
                 THEN /\ intent' = (Bug # "no-intent") /\ bound' = payload[r]
                      /\ live' = "queued" /\ callPayload' = payload[r]
                 ELSE /\ intent' = intent /\ bound' = bound
                      /\ live' = IF Matches(r) /\
                               (live = "prepared" \/ (Bug = "unknown-repost" /\ live \in {"none","unknown"}))
                                  THEN "queued" ELSE live
                      /\ callPayload' = IF live' = "queued" /\ live # "queued"
                                          THEN payload[r] ELSE callPayload
           /\ badBinding' = (badBinding \/ (intent /\ Matches(r) /\ payload[r] # bound))
           /\ UNCHANGED <<payload,receipt,calls,crashed,collected,writeResult,readResult,snapshot>>
\* Deliberately broken split lookup/start: two handlers can retain the same stale creation grant.
SplitLookup(r) == /\ Bug = "split-start" /\ req[r] = "ready" /\ ~intent
                  /\ req' = [req EXCEPT ![r] = "won"]
                  /\ UNCHANGED <<payload,intent,bound,live,receipt,calls,callPayload,
                                 crashed,collected,writeResult,readResult,badBinding,snapshot>>
\* Existing prepare/batch path: durable reservation plus current-process prepared capability.
Prepare(r) == /\ req[r] = "ready" /\ ~intent
              /\ req' = [req EXCEPT ![r] = "done"]
              /\ intent' = TRUE /\ bound' = payload[r] /\ live' = "prepared"
              /\ UNCHANGED <<payload,receipt,calls,callPayload,crashed,collected,
                             writeResult,readResult,badBinding,snapshot>>
WriteFailure(r) == /\ Faults /\ req[r] = "ready" /\ ~intent
                   /\ req' = [req EXCEPT ![r] = "done"] /\ writeResult' = "failed"
                   /\ UNCHANGED <<payload,intent,bound,live,receipt,calls,callPayload,
                                  crashed,collected,readResult,badBinding,snapshot>>
\* FULL committed, but no confirmed return / crash before queue publication: no execution capability.
UncertainRegistration(r) == /\ Faults /\ req[r] = "ready" /\ ~intent
                            /\ req' = [req EXCEPT ![r] = "done"]
                            /\ intent' = TRUE /\ bound' = payload[r] /\ live' = "none"
                            /\ writeResult' = "uncertain"
                            /\ UNCHANGED <<payload,receipt,calls,callPayload,crashed,collected,
                                           readResult,badBinding,snapshot>>
Invoke == /\ live = "queued" /\ calls < 2
          /\ live' = "sending" /\ calls' = calls + 1
          /\ UNCHANGED <<req,payload,intent,bound,receipt,callPayload,crashed,collected,
                         writeResult,readResult,badBinding,snapshot>>
Ack == /\ live = "sending" /\ live' = "sent"
       /\ UNCHANGED <<req,payload,intent,bound,receipt,calls,callPayload,crashed,collected,
                      writeResult,readResult,badBinding,snapshot>>
Unknown == /\ Faults /\ live = "sending" /\ live' = "unknown"
           /\ UNCHANGED <<req,payload,intent,bound,receipt,calls,callPayload,crashed,collected,
                          writeResult,readResult,badBinding,snapshot>>
SaveReceipt == /\ live = "sent" /\ ~receipt /\ writeResult # "receipt-error"
               /\ receipt' = TRUE /\ writeResult' = "receipt-ok"
               /\ UNCHANGED <<req,payload,intent,bound,live,calls,callPayload,crashed,collected,
                              readResult,badBinding,snapshot>>
ReceiptFailure == /\ Faults /\ live = "sent" /\ ~receipt /\ writeResult # "receipt-error"
                  /\ writeResult' = "receipt-error"
                  /\ live' = IF Bug = "sent-downgrade" THEN "unknown" ELSE live
                  /\ UNCHANGED <<req,payload,intent,bound,receipt,calls,callPayload,
                                 crashed,collected,readResult,badBinding,snapshot>>
Crash == /\ Faults /\ ~crashed /\ crashed' = TRUE /\ live' = "none"
         /\ req' = [r \in Requests |-> IF req[r] \in {"loading","ready","won"} THEN "done" ELSE req[r]]
         /\ readResult' = "none" /\ snapshot' = "none"
         /\ UNCHANGED <<payload,intent,bound,receipt,calls,callPayload,collected,writeResult,
                        badBinding>>
GC == /\ Faults /\ ~collected
      /\ (live \in {"prepared","unknown"} \/ (live = "sent" /\ receipt))
      /\ collected' = TRUE /\ live' = "none"
      /\ intent' = IF Bug = "gc-reopen" THEN FALSE ELSE intent
      /\ UNCHANGED <<req,payload,bound,receipt,calls,callPayload,crashed,writeResult,
                     readResult,badBinding,snapshot>>
View == IF receipt \/ live = "sent" THEN "sent"
        ELSE IF live # "none" THEN live
        ELSE IF intent THEN "recovered-unknown" ELSE "missing404"
Get == /\ readResult' \in IF View = "missing404" THEN {"missing404","missing410"} ELSE {View}
       /\ snapshot' = readResult'
       /\ UNCHANGED <<req,payload,intent,bound,live,receipt,calls,callPayload,crashed,
                      collected,writeResult,badBinding>>
ReadError == /\ Faults /\ readResult' = "error503" /\ snapshot' = snapshot
             /\ UNCHANGED <<req,payload,intent,bound,live,receipt,calls,callPayload,
                            crashed,collected,writeResult,badBinding>>
Next == (\E r \in Requests : Arrive(r) \/ Load(r) \/ Post(r) \/ Prepare(r)
                            \/ WriteFailure(r) \/ UncertainRegistration(r) \/ SplitLookup(r))
        \/ Invoke \/ Ack \/ Unknown \/ SaveReceipt \/ ReceiptFailure \/ Crash \/ GC \/ Get \/ ReadError
Spec == Init /\ [][Next]_vars
AtMostOnce == calls <= 1
IntentBeforeStart == live \in {"queued","sending","sent","unknown"} => intent
ContentBound == ~badBinding /\ (calls > 0 => callPayload = bound)
SentSurvivesReceiptError == writeResult = "receipt-error" /\ ~crashed => live = "sent"
ReceiptSound == receipt => calls > 0
NoUnknownExecution == (intent /\ live = "none") => View \in {"recovered-unknown","sent"}
UncertainNeverExecutes == writeResult = "uncertain" => calls = 0
NoGCRestart == collected => live = "none"
WConcurrent == ~(req[1] = "ready" /\ req[2] = "ready" /\ ~intent)
WCrashUnknown == ~(calls = 1 /\ crashed /\ readResult = "recovered-unknown")
WSentWriteFailure == ~(writeResult = "receipt-error" /\ live = "sent" /\ readResult = "sent")
WDurableSent == ~(receipt /\ crashed /\ readResult = "sent" /\ live = "none")
WRegisterUnknown == ~(writeResult = "uncertain" /\ calls = 0 /\ readResult = "recovered-unknown")
WReadError == ~(readResult = "error503" /\ snapshot = "missing404")
WWriteFailure == ~(writeResult = "failed" /\ ~intent /\ calls = 0 /\ live = "none")
WGCUnknown == ~(collected /\ intent /\ ~receipt /\ calls = 1 /\ readResult = "recovered-unknown")
=============================================================================
