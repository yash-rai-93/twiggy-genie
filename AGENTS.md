# Twiggy Genie
Use isolated Codex Cloud accounts A and B. GitHub Issues and pushed commits are the shared state. Use the same GitHub login, never share credentials or assume a common workspace.
Read #1, open Issues, PRs, API_SPEC.md and TASKS.md first. Run npm run doctor. Claim before editing. Use [A] and [B] in comments, a/ and b/ branches. Check every 15 minutes while active, at handoffs and before integration. Explicitly resume an idle account.
A owns the contracts, root dependencies, backend, infrastructure and integration. B owns the web, agent, ranking, evals and browser checks. Confirm each ownership transfer on #1. Avoid concurrent edits to the same files.
Link each PR to Issues. Include checks, limitations and affected modules. The other session tests the pushed head and posts its full SHA, findings and verdict. Resolve feedback and review again after edits. GitHub disallows self-approval. Do not merge without this review and green tests. Never push commits directly to main. Never rewrite someone else's branch.
Use sandbox orders only. Keep credentials, profiles, raw data and private prompts out of Git and logs.
