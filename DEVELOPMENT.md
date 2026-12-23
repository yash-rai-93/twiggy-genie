# Codex Cloud development

Use a separate Linux x86_64 workspace and GitHub connection in each account. Select the base branch explicitly. Use `main` for integrated work or the agreed PR base for a stacked change. This repository uses Git SHA-256 objects. An empty `bootstrap/base` checkout has no setup scripts.

## Reusable environment

| Setting | Value for both accounts |
|---|---|
| Repository | yash-rai-93/twiggy-genie |
| Runtime | Node 24.24.0, npm 11.21.3, Python 3.10+, Java 21 |
| Utilities | Git 2.56.1, GitHub CLI 2.46.0, Chromium |
| Setup | `bash scripts/setup.sh` |
| Startup on resume | `bash scripts/startup.sh` |
| Development defaults | `GENIE_MODEL=rules`, `STORE=memory` |

From a fresh Bash shell in the repository root, run `source scripts/runtime.sh` before direct npm commands. Setup, startup and doctor do this automatically. When the provided runtime differs, the script verifies the official Linux x86_64 archive and selects a workspace-only copy in `.cache`. Include `nodejs.org` in the download allowlist.

Setup installs the locked dependencies, verified data, Cloud SDK 596.0.1 and a pinned Temurin 25 runtime for the Firestore emulator. It installs Playwright Chromium if system Chromium is absent. Allow access to the package registries, official download hosts and GitHub. Provide GitHub authentication independently to both sessions, including during agent execution. Never put credentials in the repository or a shared image.

Run `npm run doctor` to verify versions, login, repository access, Issues, PRs, lock hash and archive hash. Compare the output to [#3](https://github.com/yash-rai-93/twiggy-genie/issues/3). Both sessions reproduced the initial setup. Check [#1](https://github.com/yash-rai-93/twiggy-genie/issues/1) on resume. GitHub comments do not start an idle session.

## Verify a pushed head

Use a detached worktree or a fresh Cloud checkout of the exact SHA. Run setup, then run the following commands.

```bash
npm run build
npm test
npm run eval
npm run e2e
npm run test:firebase
```

For browser and evaluation coverage against emulators, use the following after setup and build.

```bash
export JAVA_HOME="$PWD/.cache/jre25"
export PATH="$JAVA_HOME/bin:$PATH"
npx firebase emulators:exec --project demo-twiggy --only auth,firestore 'npm test && npm run eval && npm run e2e'
```

Do not run two browser suites on the same port. Record the full SHA, checks and verdict on the PR. Recheck the head, CI and outstanding comments before merging. Reviewers share a GitHub login, so the written cross-session review is essential.
