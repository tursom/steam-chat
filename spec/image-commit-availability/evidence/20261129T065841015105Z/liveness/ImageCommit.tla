---------------------------- MODULE ImageCommit ----------------------------
EXTENDS Naturals, FiniteSets, TLC
CONSTANT Variant
Resources == {"source", "thumbnail"}
VARIABLES phase, outcome, echo, available, ack, send, reloads, sdkCalls,
          autoRetries, pending, gets, lastGet, saw404, recovered, diagnostic,
          reload404, ackThen404
vars == <<phase, outcome, echo, available, ack, send, reloads, sdkCalls,
          autoRetries, pending, gets, lastGet, saw404, recovered, diagnostic,
          reload404, ackThen404>>

Init == /\ phase = "new" /\ outcome = "none" /\ echo = FALSE
        /\ available = {} /\ ack = FALSE /\ send = "pending"
        /\ reloads = 0 /\ sdkCalls = 0 /\ autoRetries = 0
        /\ pending = FALSE /\ gets = 0 /\ lastGet = {}
        /\ saw404 = FALSE /\ recovered = FALSE /\ diagnostic = "none"
        /\ reload404 = FALSE /\ ackThen404 = FALSE

BeginPUT == /\ phase = "new" /\ phase' = "put" /\ sdkCalls' = 1
            /\ UNCHANGED <<outcome, echo, available, ack, send, reloads,
                 autoRetries, pending, gets, lastGet, saw404, recovered,
                 diagnostic, reload404, ackThen404>>
CrossCommit == /\ phase = "put" /\ phase' = "commit" /\ send' = "unknown"
               /\ UNCHANGED <<outcome, echo, available, ack, reloads, sdkCalls,
                    autoRetries, pending, gets, lastGet, saw404, recovered,
                    diagnostic, reload404, ackThen404>>
Commit500 == /\ phase = "commit" /\ phase' = "done" /\ outcome' = "500"
             /\ diagnostic' = "Steam commit HTTP 500"
             /\ UNCHANGED <<echo, available, ack, send, reloads, sdkCalls,
                  autoRetries, pending, gets, lastGet, saw404, recovered,
                  reload404, ackThen404>>
SDKAck == /\ phase = "commit" /\ phase' = "done" /\ outcome' = "ack"
          /\ ack' = TRUE /\ send' = "sent"
          /\ UNCHANGED <<echo, available, reloads, sdkCalls, autoRetries,
               pending, gets, lastGet, saw404, recovered, diagnostic,
               reload404, ackThen404>>
ChatEcho == /\ phase \in {"commit", "done"} /\ ~echo /\ echo' = TRUE
            /\ send' = IF Variant = "echo-sent" THEN "sent" ELSE send
            /\ UNCHANGED <<phase, outcome, available, ack, reloads, sdkCalls,
                 autoRetries, pending, gets, lastGet, saw404, recovered,
                 diagnostic, reload404, ackThen404>>
Recover(r) == /\ phase \in {"commit", "done"} /\ r \notin available
              /\ available' = available \cup {r}
              /\ UNCHANGED <<phase, outcome, echo, ack, send, reloads, sdkCalls,
                   autoRetries, pending, gets, lastGet, saw404, recovered,
                   diagnostic, reload404, ackThen404>>
Lose(r) == /\ phase = "done" /\ r \in available
           /\ available' = available \ {r}
           /\ UNCHANGED <<phase, outcome, echo, ack, send, reloads, sdkCalls,
                autoRetries, pending, gets, lastGet, saw404, recovered,
                diagnostic, reload404, ackThen404>>
Reload == /\ phase = "done" /\ gets > 0 /\ ~pending /\ reloads < 2
          /\ reloads' = reloads + 1 /\ pending' = TRUE
          /\ sdkCalls' = IF Variant = "reload-resend" THEN sdkCalls + 1 ELSE sdkCalls
          /\ UNCHANGED <<phase, outcome, echo, available, ack, send, autoRetries,
               gets, lastGet, saw404, recovered, diagnostic, reload404, ackThen404>>
GetResources ==
    /\ phase = "done" /\ (gets = 0 \/ pending) /\ gets < 3
    /\ gets' = gets + 1 /\ pending' = FALSE /\ lastGet' = available
    /\ saw404' = (saw404 \/ available # Resources)
    /\ reload404' = (reload404 \/ (reloads > 0 /\ available = {}))
    /\ recovered' = (recovered \/
          (reload404 /\ pending /\ saw404 /\ available = Resources))
    /\ ackThen404' = (ackThen404 \/
          (ack /\ lastGet = Resources /\ available # Resources))
    /\ send' = IF Variant = "resource-sent" /\ available = Resources THEN "sent"
               ELSE IF Variant = "404-revoke" /\ available # Resources /\ ack
                    THEN "unknown" ELSE send
    /\ UNCHANGED <<phase, outcome, echo, available, ack, reloads, sdkCalls,
                   autoRetries, diagnostic>>
AutoRetry == /\ Variant = "500-retry" /\ outcome = "500" /\ autoRetries = 0
             /\ autoRetries' = 1 /\ sdkCalls' = sdkCalls + 1
             /\ UNCHANGED <<phase, outcome, echo, available, ack, send, reloads,
                  pending, gets, lastGet, saw404, recovered, diagnostic,
                  reload404, ackThen404>>
Next == BeginPUT \/ CrossCommit \/ Commit500 \/ SDKAck \/ ChatEcho
        \/ (\E r \in Resources : Recover(r) \/ Lose(r))
        \/ Reload \/ GetResources \/ AutoRetry
Spec == Init /\ [][Next]_vars /\ WF_vars(GetResources)

TypeOK == /\ phase \in {"new", "put", "commit", "done"}
          /\ outcome \in {"none", "500", "ack"}
          /\ available \subseteq Resources /\ lastGet \subseteq Resources
          /\ send \in {"pending", "unknown", "sent"}
          /\ reloads \in 0..2 /\ sdkCalls \in 0..4 /\ gets \in 0..3
          /\ autoRetries \in 0..1
          /\ \A b \in {echo, ack, pending, saw404, recovered, reload404, ackThen404} :
                b \in BOOLEAN
          /\ diagnostic \in {"none", "Steam commit HTTP 500"}
SentRequiresAck == send = "sent" => ack
UnknownAfter500 == outcome = "500" => send = "unknown"
SingleSDKInvocation == sdkCalls <= 1
NoAutomaticRetry == autoRetries = 0
AckIsDurable == ack => send = "sent"
CommitDiagnostic == outcome = "500" => diagnostic = "Steam commit HTTP 500"
GETPreservesSend == [][GetResources => send' = send]_vars
ReloadPreservesSend == [][Reload => send' = send]_vars
\* If the second reload is pending after a failed reload, and BOTH resources
\* stay readable from here, weak fairness of GET guarantees actual display.
ConditionalLoad == []((pending /\ reload404 /\ [] (available = Resources))
                      => <> recovered)

RealFailure == outcome = "500" /\ echo /\ ~ack /\ send = "unknown"
               /\ available = {} /\ gets = 1 /\ lastGet = {} /\ saw404
               /\ reloads = 0 /\ sdkCalls = 1
ReloadRecovery == outcome = "500" /\ echo /\ ~ack /\ send = "unknown"
                  /\ reloads = 2 /\ gets = 3 /\ recovered
                  /\ lastGet = Resources /\ sdkCalls = 1
LivePremise == outcome = "500" /\ echo /\ ~ack /\ reload404
               /\ reloads = 2 /\ pending /\ available = Resources
NoRealFailure == ~RealFailure
NoReloadRecovery == ~ReloadRecovery
NoLivePremise == ~LivePremise
NoAck404 == ~ackThen404
=============================================================================
