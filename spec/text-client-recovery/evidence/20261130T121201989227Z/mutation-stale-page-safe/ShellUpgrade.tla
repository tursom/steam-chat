--------------------------- MODULE ShellUpgrade ---------------------------
EXTENDS Naturals, TLC
CONSTANTS Bug, Faults
VARIABLES w, p, a
vars == <<w, p, a>>
Builds == {"old", "new", "future"}
Kinds == {"html", "js", "css"}
Group(b) == {<<b, k>> : k \in Kinds}
Private == {"auth", "api", "user-image"}
Init ==
  /\ \E latest \in (IF Faults THEN {"new", "future"} ELSE {"new"}) :
     w = [cache |-> Group("old"), candidate |-> {}, verified |-> FALSE,
           active |-> "old", installed |-> FALSE, nav |-> "idle",
           navCandidate |-> {}, navBuild |-> "none", navAssets |-> {},
           oldAsset |-> "none", privateSeen |-> {}, partialFailed |-> FALSE,
           target |-> latest, installFailed |-> FALSE]
  /\ p \in [build : {"old"}, draft : BOOLEAN, inFlight : BOOLEAN,
             unknownPayload : BOOLEAN, idle : BOOLEAN, safe : {FALSE},
             notice : {FALSE}, reloaded : {FALSE}, settled : {FALSE}]
  /\ a = [lostDraft |-> FALSE, lostFlight |-> FALSE, unsafeReload |-> FALSE,
           mixed |-> FALSE, oldAssetLost |-> FALSE, activatedBusy |-> FALSE]
Complete(b, cache) == Group(b) \subseteq cache
PageSafe == p.idle /\ ~p.draft /\ ~p.inFlight /\ ~p.unknownPayload
FetchInstall(k) ==
  /\ ~w.installed /\ <<"new", k>> \notin w.candidate
  /\ w' = [w EXCEPT !.candidate = @ \cup {<<"new", k>>}]
  /\ UNCHANGED <<p, a>>
Install ==
  /\ ~w.installed /\ (Complete("new", w.candidate) \/ (Bug = "early-activate" /\ w.candidate # {}))
  /\ w' = [w EXCEPT !.cache = @ \cup w.candidate, !.installed = TRUE,
            !.verified = Complete("new", w.candidate)]
  /\ UNCHANGED <<p, a>>
InstallFailure ==
  /\ Faults /\ ~w.installed /\ ~w.installFailed
  /\ w.candidate # {} /\ ~Complete("new", w.candidate)
  /\ w' = [w EXCEPT !.installFailed = TRUE]
  /\ UNCHANGED <<p, a>>
\* skipWaiting is available only after the entire candidate is verified/published.
Activate ==
  /\ w.installed /\ w.active = "old"
  /\ w' = [w EXCEPT !.active = "new",
            !.cache = IF Bug = "delete-old" THEN @ \ Group("old") ELSE @]
  /\ p' = [p EXCEPT !.notice = TRUE,
            !.reloaded = IF Bug = "activate-reload" THEN TRUE ELSE @,
            !.build = IF Bug = "activate-reload" THEN "new" ELSE @,
            !.draft = IF Bug = "activate-reload" THEN FALSE ELSE @,
            !.inFlight = IF Bug = "activate-reload" THEN FALSE ELSE @,
            !.unknownPayload = IF Bug = "activate-reload" THEN FALSE ELSE @]
  /\ a' = [a EXCEPT !.activatedBusy = ~PageSafe,
            !.lostDraft = (@ \/ (Bug = "activate-reload" /\ p.draft)),
            !.lostFlight = (@ \/ (Bug = "activate-reload" /\ (p.inFlight \/ p.unknownPayload))),
            !.unsafeReload = (@ \/ (Bug = "activate-reload" /\ ~PageSafe))]
UserSettles ==
  /\ ~p.settled
  /\ p' = [p EXCEPT !.draft = FALSE, !.inFlight = FALSE, !.unknownPayload = FALSE,
            !.idle = TRUE, !.settled = TRUE, !.safe = FALSE]
  /\ UNCHANGED <<w, a>>
DeclareSafe ==
  /\ PageSafe /\ ~p.safe
  /\ p' = [p EXCEPT !.safe = TRUE]
  /\ UNCHANGED <<w, a>>
BecomeBusy ==
  /\ Faults /\ p.safe /\ ~p.reloaded /\ ~p.settled
  /\ p' = [p EXCEPT !.draft = TRUE, !.idle = FALSE,
            !.safe = IF Bug = "stale-safe" THEN TRUE ELSE FALSE]
  /\ UNCHANGED <<w, a>>
AutoReload ==
  /\ w.active = "new" /\ p.notice /\ p.safe /\ ~p.reloaded
  /\ (PageSafe \/ Bug = "stale-safe")
  /\ p' = [p EXCEPT !.build = "new", !.draft = FALSE, !.inFlight = FALSE,
            !.unknownPayload = FALSE, !.notice = FALSE, !.reloaded = TRUE]
  /\ a' = [a EXCEPT !.lostDraft = (@ \/ p.draft),
            !.lostFlight = (@ \/ p.inFlight \/ p.unknownPayload),
            !.unsafeReload = (@ \/ ~PageSafe)]
  /\ UNCHANGED w
BeginNavigation ==
  /\ w.active = "new" /\ w.nav = "idle"
  /\ w' = [w EXCEPT !.nav = "fetch", !.navCandidate = {}]
  /\ UNCHANGED <<p, a>>
FetchNavigation(k) ==
  /\ w.nav = "fetch" /\ <<w.target, k>> \notin w.navCandidate
  /\ (w.target = "new" \/ k # "css")
  /\ w' = [w EXCEPT !.navCandidate = @ \cup {<<w.target, k>>}]
  /\ UNCHANGED <<p, a>>
ServeNew ==
  /\ w.nav = "fetch" /\ Complete(w.target, w.navCandidate)
  /\ w' = [w EXCEPT !.cache = @ \cup Group(w.target), !.nav = "done",
            !.navBuild = w.target, !.navAssets = Group(w.target)]
  /\ UNCHANGED <<p, a>>
\* A partial deployment/offline navigation must publish zero partial resources.
NavigationFailure ==
  /\ Faults /\ w.nav = "fetch" /\ ~Complete(w.target, w.navCandidate)
  /\ Complete("new", w.cache)
  /\ w' = [w EXCEPT !.nav = "done", !.partialFailed = TRUE, !.navBuild = "new",
            !.navAssets = IF Bug = "mix-build" THEN
                  {<<"new", "html">>, <<"old", "js">>, <<"new", "css">>} ELSE Group("new")]
  /\ a' = [a EXCEPT !.mixed = (@ \/ Bug = "mix-build")]
  /\ UNCHANGED p
\* Old hashed requests retain their URL/hash identity after new worker activation.
OldHashedRequest ==
  /\ w.active = "new" /\ w.oldAsset = "none"
  /\ w' = [w EXCEPT !.oldAsset = IF Complete("old", w.cache) /\ Bug # "old-hash-new" THEN "old" ELSE "new"]
  /\ a' = [a EXCEPT !.oldAssetLost = (~Complete("old", w.cache) \/ Bug = "old-hash-new")]
  /\ UNCHANGED p
PrivateRequest(k) ==
  /\ k \in Private /\ k \notin w.privateSeen
  /\ w' = [w EXCEPT !.privateSeen = @ \cup {k},
            !.cache = IF Bug = "cache-private" THEN @ \cup {<<"private", k>>} ELSE @]
  /\ UNCHANGED <<p, a>>
HealthyNext == (\E k \in Kinds : FetchInstall(k)) \/ Install \/ Activate
               \/ UserSettles \/ DeclareSafe \/ AutoReload \/ BeginNavigation
               \/ (\E k \in Kinds : FetchNavigation(k)) \/ ServeNew \/ OldHashedRequest
               \/ (\E k \in Private : PrivateRequest(k))
Next == HealthyNext \/ NavigationFailure \/ BecomeBusy \/ InstallFailure
Spec == Init /\ [][Next]_vars
NavigationFairness == (\A k \in Kinds : WF_vars(FetchInstall(k)) /\ WF_vars(FetchNavigation(k)))
            /\ WF_vars(Install) /\ WF_vars(Activate) /\ WF_vars(BeginNavigation)
            /\ WF_vars(ServeNew) /\ WF_vars(OldHashedRequest)
Fairness == NavigationFairness /\ WF_vars(UserSettles) /\ WF_vars(DeclareSafe) /\ WF_vars(AutoReload)
HealthySpec == Init /\ [][HealthyNext]_vars /\ Fairness
\* Healthy network/worker progress alone cannot dispose of a user's pending work.
BusyInit == Init /\ p.draft /\ p.inFlight /\ p.unknownPayload /\ ~p.idle
BusyNext == (\E k \in Kinds : FetchInstall(k)) \/ Install \/ Activate \/ BeginNavigation
            \/ (\E k \in Kinds : FetchNavigation(k)) \/ ServeNew \/ OldHashedRequest
            \/ (\E k \in Private : PrivateRequest(k))
BusySpec == BusyInit /\ [][BusyNext]_vars /\ NavigationFairness
CompleteBeforeActivate == w.active = "new" => (w.verified /\ Complete("new", w.cache))
NoPayloadLoss == ~a.lostDraft /\ ~a.lostFlight
NoDraftLoss == ~a.lostDraft
SafeReload == ~a.unsafeReload
BusyNotice == w.active = "new" /\ ~PageSafe /\ ~p.reloaded => p.notice
NoPrivateCache == w.cache \subseteq UNION {Group(b) : b \in Builds}
NoApiCache == <<"private", "api">> \notin w.cache
NoAuthCache == <<"private", "auth">> \notin w.cache
NoUserImageCache == <<"private", "user-image">> \notin w.cache
AtomicGroups == \A b \in Builds : (w.cache \cap Group(b) # {} => Complete(b, w.cache))
TypeOK == /\ w.active \in {"old", "new"} /\ p.build \in {"old", "new"}
          /\ w.candidate \subseteq Group("new") /\ w.navCandidate \subseteq Group(w.target)
NoMixedBuild == w.nav = "done" => w.navAssets = Group(w.navBuild)
OldHashIdentity == ~a.oldAssetLost /\ w.oldAsset \in {"none", "old"}
EventuallyNewNavigation == <> (w.navBuild = "new")
EventuallySafeReload == <> p.reloaded
WBusyActivation == ~(w.active = "new" /\ p.build = "old" /\ p.draft /\ p.inFlight
                     /\ p.unknownPayload /\ p.notice /\ ~p.reloaded)
WNewNavigation == ~(w.navBuild = "new" /\ w.navAssets = Group("new") /\ p.build = "old" /\ p.draft)
WPartialFallback == ~(w.partialFailed /\ w.target = "future" /\ w.navBuild = "new" /\ w.navAssets = Group("new")
                      /\ w.navCandidate # {} /\ ~Complete("future", w.navCandidate))
WPartialInstall == ~(w.installFailed /\ w.active = "old" /\ ~w.installed /\ w.cache = Group("old"))
WOldAssets == ~(w.active = "new" /\ w.oldAsset = "old" /\ p.build = "old" /\ p.draft)
WSafeReload == ~(p.reloaded /\ p.settled /\ ~p.draft /\ ~p.inFlight /\ ~p.unknownPayload)
=============================================================================
