# Contact for the User-Agent and a deploy-host probe

Type: `wayfinder:task` (HITL) · Status: open · Blocked by: none · Claimed by: none

## Question

Nothing to decide here; two things must happen before the Wiktionary source can be locked. First, the owner chooses a real contact (an email address or a URL) for the User-Agent our backend sends to Wikimedia, as their API etiquette asks. Second, from the real deploy host (not a cloud session), send about five requests to `https://en.wiktionary.org/api/rest_v1/page/definition/worship` with that User-Agent and confirm they succeed, which settles whether the 429s seen from the cloud session were only the shared IP pool. Record the contact's location (not the address itself, if private) and the result here. Do not send the project's name or private details anywhere else.

## Notes

- 2026-11-29: four requests from a local (non-cloud) machine with a placeholder User-Agent (no contact) all returned 200: `worship`, `born again`, `Holy Spirit`, `sola_scriptura`. This supports the shared-egress explanation for the cloud 429s but does not replace the deploy-host probe with the real contact. Details: [research 04](../research/04-dictionary-sources-refresh.md#1-wiktionary-re-probe-local-machine-2026-11-29).
- 2026-12-01: the owner chose the **public GitHub repository URL** as the contact. The backend sends `Perspectize/<version> (+https://github.com/CodeWarrior-debug/perspectize)`, set through `WIKTIONARY_CONTACT`. No email is sent. The deploy-host probe is to run through the Sevalla connector if it can run a command in the backend container; otherwise the owner pastes the curl commands into Sevalla's web terminal.
