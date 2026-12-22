# Security and privacy

Report issues privately to the maintainer. Include the affected revision, a time window and synthetic reproduction details. Keep credentials, real profiles, raw logs and Terraform state out of GitHub. If exposure is suspected, revoke the affected session or rotate the affected credential and investigate access before reopening traffic.

## Trust boundaries

| Boundary | Control | Remaining exposure |
|---|---|---|
| Browser to Express | Helmet, origin checks, no-store, bounded JSON, bearer scopes and request quotas | Browser script access to a stored bearer is sensitive. Use synthetic profiles and log out on shared devices. Origin checks do not authenticate clients. |
| External assistant to MCP | The bearer determines the user. Tools validate inputs and outputs. Personal tokens can revoke only the presented session. | A holder can manage simulated orders. Third-party clients must show the preview and obtain permission. The server cannot observe that conversation. |
| Model to commerce | The planner treats extraction as a hint. Typed operations check the saved profile, availability and exact preview. Orders above ₹2,000 require a second distinct ID. | Allergy data comes from the supplied catalogue. This simulator cannot guarantee ingredient safety. Avoid sensitive prompts. |
| Server to Firestore | Browser rules deny direct access. The Admin SDK bypasses rules, so server ownership checks remain essential. Session IDs are random and only hashes are stored. | A compromised runtime identity has database privileges. Keep access restricted and review IAM separately. |
| Delivery to GCP | Main workflow federation, scoped deployment permissions, Secret Manager and digest images | Protect the state bucket and all historical versions. Restrict who may merge changes to deployment code. |

## Lifecycle and failure handling

Tokens expire after 24 hours. Reads check expiry independently of delayed TTL deletion. Revoking one bearer does not invalidate siblings. If a personal bearer is lost, there is no web session inventory or remote kill switch yet. Use a private operator escalation for an incident. Do not promise immediate global sign-out.

Addresses, preferences, conversations and nested simulated orders can outlive sessions. No automatic user purge is enabled. Before a deletion request is executed, verify ownership, inventory nested orders, sessions, sign-in records and backups, and obtain operator authorization. See DECISIONS.md and MIGRATION_PLAN.md. Use only synthetic data for drills.

The service logs request IDs, route patterns, status, duration and aggregate model usage. Review platform logs separately for request URLs. Never send tokens in query strings. On uncertain writes, fetch state before retrying. Stop promotion for a confirmed cross-user read, unsafe cart, replayed order or missing consent.

## Verification

Run npm test, npm run test:firebase, npm run test:redis and python3 tests/sprint-recovery.py in the configured Cloud workspace. The production dependency check runs npm audit with a high severity failure threshold. This covers package advisories only. Image scanning, full-history secret review, alert delivery and managed restore still require evidence.
