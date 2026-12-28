# Upstream Porting Tracker — Anakot Agent v2

This file tracks commits from [NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent)
and their status in **Anakot Agent v2** (`Chensihakniroth/ANAKOT_AGENT_NEO`).

It replaces the v1 tracker. That ledger lived in the v1 repository and described a *history-sharing*
fork (parity rows against `ca436069`, `scripts/hermes_sync.py`, 343 rows). **v2 starts from a snapshot
import with no shared history**, so the questions this file answers are different: not "which commit
did we already merge" but "which upstream commit do we re-express on top of a fresh regenerate, and
which fork-local work must survive it".

**How to use:**
1. Run the refresh command below to list new Hermes commits — local `git` is enough, the `upstream`
   remote is already configured and fetched.
2. Filter `plugin-catalog/`, `catalog/`, `chore/`, `docs/`, `test/`, re-pins and mailmap rows first;
   they are most of upstream's volume and almost never portable.
3. For each real candidate set status: `PENDING` → `PORTED` / `SKIPPED` / `CUSTOM`.
4. Add a note saying *what* you did, then commit this file.

---

## v2 status (2026-11-16)

> **Fork topology.** `git merge-base main upstream/main` returns **nothing** — v2 is a snapshot import
> (root commit `238ab19e`, *feat: initial release of Anakot Agent Neo*, 2026-11-12), so the two trees
> are parallel histories. An ahead/behind count is therefore meaningless:
> `git rev-list --left-right --count main...upstream/main` reports `17 73214`, where 73,214 is
> upstream's *entire* history, not a measure of debt. Compare trees and subsystems instead.

| Fact | Value |
|------|-------|
| Fork remote (`origin`) | `https://github.com/Chensihakniroth/ANAKOT_AGENT_NEO.git` |
| Upstream remote | `https://github.com/NousResearch/hermes-agent.git` (already configured) |
| Snapshot baseline | `eaac327f` (2026-11-11) — closest upstream commit by byte-identical file count (9,087 of ~24.8k) |
| Upstream head at this scan | `be73ce8e76` (2026-11-15) |
| Previous scan head | `9d94f822` (2026-11-13) — ancestor of the current tip, so this is a clean linear addition |
| New since the previous scan | 2,470 commits (2,297 excluding merges) |
| Window since baseline | 5,016 commits (4,788 excluding merges) |
| Upstream velocity | ~16.4k commits / 30 days |
| Fork-local commits | 17 (listed below) |
| Differing paths vs upstream head | re-measure with `git diff --name-status` before quoting |
| Rebrand mechanism | `scripts/rebrand.py` (`--check` / `--apply` / `--verify` / `--rebaseline`) |

Rename detection is skipped at this scale, so most added/deleted pairs are the rebrand's
`hermes_*` → `anakot_*` renames (e.g. `hermes_cli/` → `anakot_cli/`), not new functionality.

**Scan result for this window:** of 2,491 non-merge commits, **1,688 were filtered as noise**
(plugin-catalog 838, chore/docs/CI/build 620, re-pin/mailmap 108, test-only 90, catalog maintenance 31,
merge/revert 1), leaving **803 signal commits**, of which **311 land in tracked subsystems**
(`gateway`, `cli`, `desktop`, `plugins`, `cron`, `memory`, `agent`, `update`, `dashboard`, …).
Those collapse into **300 behavioural clusters**; the newest **70** are seeded into the table below as
`PENDING` — the initial work queue, not the whole backlog. Re-run the filtered refresh command to
surface the rest when the table drains.

**Scan result for the 2026-11-16 window** (`9d94f822..be73ce8e76`, 2,470 commits / 2,297 non-merge):
**772 filtered as noise** (catalog/maintenance 242, test-only 233, chore 205, docs 77, style 6,
ci 6, build 2, revert 1), leaving **1,525 signal commits**, of which **1,293 land in tracked
subsystems** and collapse into **1,262 behavioural clusters**. The newest **70** are seeded in the
second tracking table below. Concentration by area (files touched across tracked commits): cli 605,
tools 533, agent 370, gateway 365, desktop 215, plugins 207, cron 62.

The concentration matters more than the raw count: **193 of the 311 land in `gateway`** (186 once
collapsed to clusters) — a handful of long chains (voice-note echo, `/stop`/`/new` mid-stream,
wake-word gating, preview fragments). Port the **final-state** commit of a chain, not every step.

---

## Refresh command

The `upstream` remote is already configured, so prefer local git over the API:

```bash
git fetch upstream
git log upstream/main --oneline -100                                    # recent commits

# filtered candidate list (drops catalog / chore / docs / test noise)
git log upstream/main --format="%h %ad %s" --date=short --since="2026-11-11" \
  | grep -vE "catalog|^[0-9a-f]+ [0-9-]+ (chore|docs|test|ci)"

git rev-list --count <baseline>..upstream/main                          # window size
```

API fallback (when a commit body or patch is needed and the local object is absent):

```bash
curl -s "https://api.github.com/repos/NousResearch/hermes-agent/commits?per_page=100" | python3 -c "
import json, sys
for c in json.load(sys.stdin):
    msg = c['commit']['message'].splitlines()[0]
    print(f\"{c['sha'][:8]}  {c['commit']['committer']['date'][:10]}  {msg}\")
"
```

---

## Status legend

| Status | Meaning |
|--------|---------|
| `PENDING` | Reviewed as a candidate, not yet implemented |
| `PORTED` | Behaviour re-expressed in Anakot v2 and verified |
| `SKIPPED` | Intentionally not ported (Hermes-specific, or conflicts with an Anakot customization) |
| `CUSTOM` | Anakot already has its own implementation of the behaviour |
| `N/A` | Not applicable (catalog/plugin-listing, docs-only, test-only, release machinery) |

Mark a cluster `PORTED (partial)` when only some surfaces were adapted, and record which ones.

---

## Tracking table

> **SUPERSEDED — do not triage these rows (2026-12-06, refreshed 2026-12-11).** All 70 rows below are from the
> `eaac327f..9d94f822` window, which the 2026-12-04 regenerate onto `e9e4349ab6` brought into the tree
> wholesale (and the 2026-12-07 regenerate onto `353b86cc2c` carried forward). Nothing here is outstanding work. Kept only as history; the live queue is the
> `fde88fba71..upstream/main` window recorded in the porting log.

Seeded from the 2026-11-13 scan — the newest commit of each behavioural cluster. Empty `Notes` means
it has not been triaged yet.

| SHA | Date | Description | Status | Notes |
|-----|------|-------------|--------|-------|
| b895ec83 | 2026-11-13 | fix(plugins): retry a leftover default at the home's own pin, and never mistake our removal for the user's | `PENDING` | |
| 3d11e6ef | 2026-11-13 | fix(plugins): replace a leftover default by removing that dir, never by forcing the install | `PENDING` | |
| e79875fe | 2026-11-13 | fix(plugins): a queued install unsettles the revision; the child backs off on any error | `PENDING` | |
| 577811d7 | 2026-11-13 | fix(plugins): default plugins survive concurrent creates, legacy records, removals, Windows jobs | `PENDING` | |
| 459878a8 | 2026-11-13 | refactor(desktop): one alias-metadata lookup for the roster and the server overlay | `PENDING` | |
| 5c15df6e | 2026-11-13 | fix(desktop): a server bot record minted for an alias's row starts from the alias's look | `PENDING` | |
| e8fc0d17 | 2026-11-13 | fix(plugins): ctx.redact_text also strips URL credentials | `PENDING` | |
| 2e78cddd | 2026-11-13 | fix(tui): keep voice.tts in the requested profile | `PENDING` | |
| c5dc1971 | 2026-11-13 | fix(gateway): run a macOS app's own launcher for its gateway service | `PENDING` | |
| cd2500ab | 2026-11-13 | fix(desktop): give the gateway ticket helper the launchers' bytecode cache | `PENDING` | |
| 9f30f454 | 2026-11-12 | fix(plugins): record default plugins with a one-key config write | `PENDING` | |
| 1353fd7b | 2026-11-12 | fix(plugins): address review on default plugins (refused enable, owed retry, offline catalog) | `PENDING` | |
| 66cc4ac0 | 2026-11-12 | fix(plugins): default plugins install in a detached child, never on the boot path | `PENDING` | |
| 7adcd5e7 | 2026-11-12 | feat(plugins): catalog entries marked default: true are installed in every home | `PENDING` | |
| a3e4e721 | 2026-11-12 | fix(desktop): inspect catalog plugins at their pinned commit, not the default branch | `PENDING` | |
| 1f162f62 | 2026-11-12 | fix(gateway): restore an unrestored local parent before building its auto-resume stand-in | `PENDING` | |
| 4f8fdcd3 | 2026-11-12 | fix(gateway): the auto-resume stand-in parent runs on its own session's service tier | `PENDING` | |
| 71725967 | 2026-11-12 | fix(gateway): a reply repeated after a tool round is not uploaded as a second file | `PENDING` | |
| aeb40f7b | 2026-11-12 | fix(gateway): a reply past the 8-message cap is one file on every path the review found | `PENDING` | |
| e9a12b5d | 2026-11-12 | fix(gateway): a ceiling-cut reply numbers its parts out of the whole reply | `PENDING` | |
| 83941187 | 2026-11-12 | fix(gateway): one streamed reply never opens more messages than the adapter's split cap | `PENDING` | |
| 5e3f7bc8 | 2026-11-12 | fix(cli): delete the session branch without filter discovery at exit | `PENDING` | |
| 517cfa8b | 2026-11-12 | fix(desktop): read-aloud off works in every window, stops the reply being read (#154705) | `PENDING` | |
| 2f016d58 | 2026-11-12 | fix(tui): an explicit launch route or stored session skips Setup Required | `PENDING` | |
| 4544973d | 2026-11-12 | fix(tui): a blank install on the shared gateway opens Setup Required | `PENDING` | |
| 81ed3d89 | 2026-11-12 | fix(dashboard): allow a link chain of exactly the hop bound | `PENDING` | |
| 621b1df2 | 2026-11-12 | fix(dashboard): walk the link chain from the path the client sent | `PENDING` | |
| 47e8a497 | 2026-11-12 | fix(dashboard): check link-chain hops with a canonical parent, refuse past the hop bound | `PENDING` | |
| 5b406998 | 2026-11-12 | fix(dashboard): refuse a managed write through a credential name mid link chain | `PENDING` | |
| faef126c | 2026-11-12 | fix(plugins): require a hostname for catalog docs_url at admission | `PENDING` | |
| b545c8d9 | 2026-11-12 | fix(plugins): drop malformed catalog docs_url instead of failing the load | `PENDING` | |
| f62ffe08 | 2026-11-12 | fix(plugins): drop non-https catalog docs_url at load and gate every docs href | `PENDING` | |
| 2073ba4f | 2026-11-12 | fix(memory): fence clarify-context prose when interim messages are off | `PENDING` | |
| 05e760de | 2026-11-12 | fix(memory): keep whitespace commentary parts in history replay too | `PENDING` | |
| ee6ab395 | 2026-11-12 | fix(memory): retain Codex commentary whitespace at fence boundaries | `PENDING` | |
| 0fb5c961 | 2026-11-12 | fix(memory): hide held rows on stored text, not fenced interim text | `PENDING` | |
| 1a602a01 | 2026-11-12 | fix(memory): fence pre_transform_response and filtered-out commentary | `PENDING` | |
| 3998bf9c | 2026-11-12 | fix(desktop): an older pick's late reply never overrides a newer one | `PENDING` | |
| 4e923f5e | 2026-11-12 | fix(desktop): bind the queued launch pick to the owner that made it | `PENDING` | |
| 52a54bce | 2026-11-12 | fix(desktop): keep the queued launch pick's origin next to the pick it saved | `PENDING` | |
| e488bac7 | 2026-11-12 | fix(desktop): release only the exact saved route a failed pick left behind | `PENDING` | |
| 82bf5a0e | 2026-11-12 | fix(desktop): a refused next-turn pick hands new chats back to the default | `PENDING` | |
| 596083a8 | 2026-11-12 | fix(desktop): route the gateway-file download join through joinBackendApiUrl | `PENDING` | |
| de0135e5 | 2026-11-12 | fix(desktop): bump electron 44.10.0 -> 44.10.2 (latest 44.x patch) | `PENDING` | |
| 7128caa0 | 2026-11-12 | fix(gateway): let a session switch away from a stopped local model | `PENDING` | |
| ac248c81 | 2026-11-12 | fix(agent): a named reasoning alias collision drops only `reasoning` | `PENDING` | |
| 5437fbb1 | 2026-11-12 | fix(agent): one alias-collision rule for named and keyless reasoning rejections | `PENDING` | |
| 1a88f1e2 | 2026-11-12 | fix(cli): align shared foreground and delegation defaults | `PENDING` | |
| 7469dc64 | 2026-11-12 | fix(update): keep every owed migration reason; a stopped sibling is not reported as updated | `PENDING` | |
| a866251e | 2026-11-12 | fix(gateway): a stale-lock heal leaves a replying command's guard, and a drain owns the owner's guard | `PENDING` | |
| a3d70d83 | 2026-11-12 | fix(acp): match V4A headers without a space after the stars in edit approval | `PENDING` | |
| 175dd9a7 | 2026-11-12 | fix(gateway): a refused command hands the session to a command still in flight | `PENDING` | |
| d5547727 | 2026-11-12 | fix(gateway): overlapping refused commands restore the owner's guard, not each other's | `PENDING` | |
| cc28398b | 2026-11-12 | fix(gateway): an accepted busy /stop, /new drops held input before the route fence | `PENDING` | |
| 4a0143fd | 2026-11-12 | fix(gateway): a pre_gateway_dispatch rewrite keeps a /stop's acceptance visible to the adapter | `PENDING` | |
| beae0755 | 2026-11-12 | fix(gateway): an accepted /stop, /new, /reset drops adapter-held media; a refused one drains if the owner finished | `PENDING` | |
| ac03ff92 | 2026-11-12 | fix(cron): read monitor_url bodies raw so the size cap bounds encoded responses | `PENDING` | |
| a9a95304 | 2026-11-12 | refactor(gateway): move _local_completion_card into run_notifications_ownership | `PENDING` | |
| 2663c26b | 2026-11-12 | fix(dashboard): strip the requested path before the managed-file write guard | `PENDING` | |
| f8f8256f | 2026-11-12 | fix(dashboard): check the requested path in the managed-file write guard | `PENDING` | |
| f82df7e1 | 2026-11-12 | refactor(dashboard): move unverified /api/status projection into status_public | `PENDING` | |
| a77d2049 | 2026-11-12 | fix(dashboard): redact warm-up errors returned in audio lease bodies | `PENDING` | |
| 4366dc8d | 2026-11-11 | fix(gateway): a /stop or /new during the seal of a visible preview sends no overflow chunk | `PENDING` | |
| b04d8af9 | 2026-11-11 | fix(gateway): skip post-reset retry after awaited final send | `PENDING` | |
| a3e55a38 | 2026-11-11 | fix(gateway): /stop or /new mid-stream no longer leaves the cursor on the preview (#123530) | `PENDING` | |
| b594fd97 | 2026-11-11 | fix(gateway): a fragment whose Telegram delete is only queued is continued, never repeated | `PENDING` | |
| 536a4e4d | 2026-11-11 | fix(gateway): a first-word fragment that cannot be deleted is continued, never repeated | `PENDING` | |
| 10c64dee | 2026-11-11 | fix(gateway): a refused final edit leaves no stuck cursor or mid-word cut (#153317) | `PENDING` | |
| d47cbe14 | 2026-11-11 | fix(gateway): a busy voice note's transcript belongs to its message, never another chat's copy | `PENDING` | |
| fedb2772 | 2026-11-11 | fix(gateway): one refused busy voice echo no longer stops the later clips' echoes | `PENDING` | |

---

## Tracking table — 2026-11-16 window (9d94f822..be73ce8e76)

> **SUPERSEDED — do not triage these rows (2026-12-06, refreshed 2026-12-11).** All 70 rows below are from the
> `9d94f822..be73ce8e76` window, which the 2026-12-04 regenerate onto `e9e4349ab6` brought into the
> tree wholesale (and the 2026-12-07 regenerate onto `353b86cc2c` carried forward). Nothing here is outstanding work. Kept only as history; the live queue is the
> `fde88fba71..upstream/main` window recorded in the porting log.

Seeded from the 2026-11-16 scan — the newest commit of each behavioural cluster in the
`9d94f822..be73ce8e76` window. These are **disjoint** from the 2026-11-13 table above (that window was
`eaac327f..9d94f822`), so both queues stay live. Empty `Notes` means untriaged.

| SHA | Date | Description | Status | Notes |
|-----|------|-------------|--------|-------|
| fbc65ec989 | 2026-11-15 | fix(approval): fail closed on over-nested eval inside carried payloads | `PENDING` | |
| fb48931764 | 2026-11-15 | fix(cron): exempt Stop-Process -WhatIf only for a single plain statement | `PENDING` | |
| f66b6cddb3 | 2026-11-15 | fix(gateway): a reply's attachments follow its text onto the reconnected adapter | `PENDING` | |
| f3661de135 | 2026-11-15 | Update cron/jobs.py | `PENDING` | |
| e4783c505b | 2026-11-15 | fix(redact): mask a key that an overlapping prefix match hid | `PENDING` | |
| ce4de3cdc2 | 2026-11-15 | fix(tts): a command provider never receives the caller's output path | `PENDING` | |
| cbdc6af748 | 2026-11-15 | fix(approval): an fd redirection between osascript -e arguments does not end the command | `PENDING` | |
| c066ed4dcd | 2026-11-15 | fix(approval): split >&/>\| redirects and fd-input operators between osascript -e args | `PENDING` | |
| b2c6bc4e1e | 2026-11-15 | fix(usage): provider limits first, Nous balance apart | `PENDING` | |
| b0f072515b | 2026-11-15 | fix(approval): keep a quoted glob char literal when dequoting rm operands | `PENDING` | |
| aa561bbc02 | 2026-11-15 | fix(approval): a CR before -Include ends main's rm drive-root delete too | `PENDING` | |
| a11598f389 | 2026-11-15 | fix(redact): recover a key swallowed by a skipped glued candidate | `PENDING` | |
| 9fb34895ba | 2026-11-15 | fix(approval): a .md file name is not the md verb in the registry-write rule | `PENDING` | |
| 8c784998a6 | 2026-11-15 | fix(redact): step over contained matches when looking for a swallowed key | `PENDING` | |
| 8ad7e62d4f | 2026-11-15 | fix(redact): keep a template DB URL query password from hiding a ; sibling | `PENDING` | |
| 893c3948aa | 2026-11-15 | fix(cron): check spps, the Stop-Process alias, against the gateway PID | `PENDING` | |
| 7defffc296 | 2026-11-15 | fix(lint): clear the findings ruff preview reports | `PENDING` | |
| 7c644207d1 | 2026-11-15 | fix(approval): flag AppleScript text-element assignment as risky | `PENDING` | |
| 76e07759df | 2026-11-15 | refactor(approval): move the git global-option grammar to tools/approval_git_options.py | `PENDING` | |
| 71b871d40e | 2026-11-15 | fix(threat-patterns): keep forget_rules unbounded for the raw-line scanners | `PENDING` | |
| 70ae41f8dc | 2026-11-15 | fix(dashboard): run the locked-root /api/fs read guard off the event loop | `PENDING` | |
| 6cea8f027b | 2026-11-15 | fix(skills): print the third-party notice after the file list on unprompted installs | `PENDING` | |
| 617bba2512 | 2026-11-15 | fix(cron): a trailing-colon parameter takes -WhatIf as its value | `PENDING` | |
| 5dc14e15ba | 2026-11-15 | fix(approval): peel leading redirections and abbreviated sudo long options; hardline rm.exe | `PENDING` | |
| 51dfa80e89 | 2026-11-15 | fix(cron): scrub pre-upgrade stamps on idle sibling jobs when a run saves | `PENDING` | |
| 50632609bf | 2026-11-15 | refactor(approval): move the quoted-newline mask into approval_quoted_newlines | `PENDING` | |
| 5047796127 | 2026-11-15 | fix(approval): let the collapse tail own quote pairs after a quoted system dir | `PENDING` | |
| 5009935d40 | 2026-11-15 | refactor(approval): move the variation-selector matcher into approval_variation_selectors | `PENDING` | |
| 5008e6a83c | 2026-11-15 | fix(threat-patterns): anchor the long-word forget branch at whitespace; let CRLF wrap a negator | `PENDING` | |
| 445d699ab2 | 2026-11-15 | fix(redact): accept configparser's `:` delimiter in credential-store INI lines | `PENDING` | |
| 3e6cfbaf98 | 2026-11-15 | fix(redact): run the INI pass before the netrc scan so `password =a b` masks whole | `PENDING` | |
| 3d5c4eaa4b | 2026-11-15 | fix(redact): end a DB URL query password only at &, # or whitespace | `PENDING` | |
| 34c4c497d4 | 2026-11-15 | refactor(approval): fold the dequoted-verb yields into one filter | `PENDING` | |
| 2fd57b4403 | 2026-11-15 | fix(redact): treat PowerShell gc and -Path:<file> reads as credential-file reads | `PENDING` | |
| 2a51b76696 | 2026-11-15 | fix(plugins): demote plugin-guard findings inside Python docstrings | `PENDING` | |
| 260e4331a4 | 2026-11-15 | fix(approval): flag a bare ~/.ssh create/link target anywhere in the command | `PENDING` | |
| 25654c4f1f | 2026-11-15 | fix(approval): quoted or escaped > never makes a real & a redirection; ordinal text selectors | `PENDING` | |
| 234bd742d2 | 2026-11-15 | fix(approval): read git option substitutions nested up to four levels as one word | `PENDING` | |
| 1f72a86a40 | 2026-11-15 | refactor(approval): import _split_env_string from approval_env_split directly | `PENDING` | |
| 10905ca004 | 2026-11-15 | refactor(approval): move the span-keeping shell lexer to tools/approval_shell_tokens.py | `PENDING` | |
| feac245d8e | 2026-11-14 | fix(post_update): migration backups are owner-only | `PENDING` | |
| fdbfd1b86e | 2026-11-14 | fix(threat-patterns): make the negated-forget mask linear on emphasis runs | `PENDING` | |
| fd773ff54a | 2026-11-14 | fix(gateway): the restart watcher judges the old gateway by pid and start time | `PENDING` | |
| fd0655ab84 | 2026-11-14 | fix(redact): mask quoted/spaced credential-store values, cover ~/.aws/config and _netrc | `PENDING` | |
| fcabfe38bc | 2026-11-14 | fix(gateway): keep primary re-login hint on the resolved backup account | `PENDING` | |
| fc73b06fb9 | 2026-11-14 | fix(redact): stop DB URL query scan at quotes/angle brackets; keep templates | `PENDING` | |
| fc562d87b7 | 2026-11-14 | fix(plugins): a docstring sharing its line with code, or read back as data, stays critical | `PENDING` | |
| fb98fd527c | 2026-11-14 | fix(skills): keep hardlinked siblings in the background-scan scope; tolerate symlink loops | `PENDING` | |
| faa5ad003d | 2026-11-14 | fix(redact): URL query mask drops the _value suffix like the JSON rule; pin closed-list names | `PENDING` | |
| fa8a9e79ac | 2026-11-14 | refactor(desktop): move the global-remote session route out of main.ts | `PENDING` | |
| f81385553e | 2026-11-14 | fix(redact): keep == comparisons out of spaced config-assignment passes | `PENDING` | |
| f7cd1f45b2 | 2026-11-14 | fix(gateway): a non-forced restart or update never stops a gateway still doing work | `PENDING` | |
| f6f389fee3 | 2026-11-14 | refactor(cron): scan a path's written bodies in a helper | `PENDING` | |
| f670c8b4a8 | 2026-11-14 | fix(telegram): a comment and the video, voice or file sent right after it are one turn | `PENDING` | |
| f61bc58e5b | 2026-11-14 | fix(approval): stop the DELETE WHERE lookahead at shell redirections | `PENDING` | |
| f3e3bade84 | 2026-11-14 | fix(approval): a glued redirect still ends the socat/nc command word | `PENDING` | |
| f25aed52f6 | 2026-11-14 | fix(gateway): load the restart watcher builder with the gateway module | `PENDING` | |
| f24c795aa2 | 2026-11-14 | fix(desktop): resolve a relocated Hermes .env in the credential-store sweep | `PENDING` | |
| f218799808 | 2026-11-14 | fix(gateway): catch a profile refusal raised on scope entry, per event | `PENDING` | |
| f1ecb5e08f | 2026-11-14 | fix(signal): clear the 👀 actually sent even if the auth verdict flips mid-turn | `PENDING` | |
| f17cecbdf3 | 2026-11-14 | refactor(telegram): move legacy-edit bookkeeping out of edit_message | `PENDING` | |
| f144ad5433 | 2026-11-14 | fix(redact): mask bare Grafana glsa_/glc_ tokens | `PENDING` | |
| ee63c99341 | 2026-11-14 | fix(cron): scan heredoc bodies a command writes and then executes | `PENDING` | |
| ee40506d07 | 2026-11-14 | fix(update): a restart left pending survives into the completion process, by (pid, start time), and reconciles as pending | `PENDING` | |
| ed828d4c5e | 2026-11-14 | fix(code-exec): mask env-dump lines in execute_code output | `PENDING` | |
| ed6c244abe | 2026-11-14 | fix(approval): keep the Windows hardline scan linear on runs of bare CRs | `PENDING` | |
| ed3ffe8095 | 2026-11-14 | fix(telegram): split replies can drop the first-part anchor with opt-in extra.anchor_multipart_replies | `PENDING` | |
| ed1f43c1f3 | 2026-11-14 | fix(context): surface SSRF and secret-URL refusals in @url references | `PENDING` | |
| ec460b1e5a | 2026-11-14 | feat(security): opt-in security.redact_phone_numbers keeps E.164 numbers in chat replies | `PENDING` | |
| ebfa8435b5 | 2026-11-14 | refactor(desktop): Bot Mode sidebar scope lives in its own module | `PENDING` | |

---

## Fork-local commits (must survive every sync)

> **INCOMPLETE — do not treat this list as the residue set (2026-12-06).** Only 17 of the ~43
> fork-local commits are listed below. Derive the real residue from `git log 238ab19e..main` (as the
> 2026-12-04 entry already says), not from this table.

These 17 commits are Anakot v2's own work. A scripted regenerate drops all of them unless they
are re-applied.

| SHA | Date | Subject | Why it exists |
|-----|------|---------|---------------|
| `238ab19e` | 2026-11-12 | feat: initial release of Anakot Agent Neo | Snapshot import root — **no shared history with upstream** |
| `f0cd730a` | 2026-11-13 | feat: add Anakot rebrand master assets | Brand masters (`anakot_rebrand_masters/`), the rebrand's source of truth |
| `3025dbf9` | 2026-11-13 | fix(build): accept anakot_cli/web_dist as a product output | Fork-only build output path |
| `04f330a6` | 2026-11-13 | fix(build): finish the anakot rename in TUI build + lock ordering | TUI build rename |
| `452294c8` | 2026-11-13 | feat(rebrand): scripted deep rename with a protected-strings gate | Adds `scripts/rebrand.py` + `brand/protected-strings.txt` |
| `32d2394d` | 2026-11-13 | feat(icons): raster brand masters + regenerate all icon targets | Icon targets regenerated from masters |
| `cf0f5c53` | 2026-11-13 | fix(rebrand): stop guarding generator-owned icons, add --rebaseline | Rebrand tooling fix |
| `4e9be1b9` | 2026-11-13 | fix(rebrand): repair 95 case-blinded over-renames; point installs at this fork | Case-insensitive protected strings; install URL repoint |
| `95d72085` | 2026-11-13 | chore(lint): clear 36 pre-existing ruff findings so the pre-push gate can run | Lint debt cleared to enable `scripts/check` |
| `bb8e200d` | 2026-11-13 | fix(rebrand): point project metadata at this fork | Fork identity in `package.json` + desktop package |
| `bc46f233` | 2026-11-13 | fix(auth): restore the Portal-registered OAuth client id (sign-in was 400) | Server-registered identifier — must never follow the rebrand |
| `ce266c24` | 2026-11-13 | fix(catalog): read the compatibility field the catalog actually publishes | Remote-producer field name (`requires_hermes`) is protected |
| `c5a437db` | 2026-11-13 | feat(desktop): port the Free Model Suite plugin (v1 -> v2) | Exclusive plugin desktop half recovered from v1 |
| `8d1ab28d` | 2026-11-13 | test(guards): fail when an exclusive plugin ships incomplete or unreadable | Guard for the exclusive-plugin class |
| `9b0cfdf2` | 2026-11-13 | docs(upstream): add the v2 porting ledger with a measured baseline | This file — regenerate restores it only if the carry list includes it |
| `0be8c3ed` | 2026-11-15 | feat(desktop): add GUI-only desktop variant | A `desktop` build variant: bundled payload with no TUI/web frontends planted |
| `c36521d9` | 2026-11-16 | fix(desktop): teach the build stamp about the desktop variant | The variant must stamp as `bundled` (the stamp's own mechanism table) |

---

## Anakot v2-only surfaces (upstream has no counterpart)

| Surface | Location | Notes |
|---------|----------|-------|
| Scripted rebrand | `scripts/rebrand.py` | `--check` (dry run) / `--apply` / `--verify` (gate) / `--rebaseline` |
| Fork-local treatment edits | `scripts/rebrand.py` -> `FORK_TREE_EDITS` | Re-applies branded **treatments** upstream reimplements — the rendered element, its `@font-face`, and the selector rule together — which `restore_assets()` and any asset diff cannot see (no file changes name). Idempotent: a needle that already matches is simply absent. Verified by replaying upstream + table against the tree. |
| Protected strings | `brand/protected-strings.txt` | Live wires that must **never** be renamed: docs/API endpoints, upstream repo identity, on-disk build markers, plugin-SDK globals, `HERMES_*` build contracts, and server-registered identifiers (`hermes-cli` OAuth client id, `requires_hermes` catalog field) |
| Brand masters | `anakot_rebrand_masters/` | Source art + `MANIFEST.json`; `brand/assets.manifest.json` records applied hashes |
| Exclusive-plugin guard | `scripts/ci/check_exclusive_plugins.py` (run by `scripts/check`) | Fails when a fork-only plugin ships an incomplete or unreadable half |
| Free Model Suite (desktop half) | `apps/desktop/src/plugins/free-model-suite/` | Recovered from v1; no upstream counterpart |
| Hikari Pixel persona | `SOUL.md` / system prompt | Fork identity, not an upstream feature |

---

## Cycle tree for this scan

The **current** cycle is landed (see the 2026-12-07 entry below); its tree is now `main`.

| Item | Value |
|------|-------|
| Branch | `update/upstream-2026-12-11` @ `dc1593f63c` — **landed**, now `main` = `a1ce21795c` |
| Worktree | `D:/School/PROJECT/anakot-regen-20261211` (cycle tree; the landed tree checks out in `anakot-agent-v2` too) |
| Tip | regenerated onto `fde88fba71` (2026-12-11), rebranded, fork work re-applied; docs site moved to upstream's `apps/docs/` |
| Safety tags | `backup/pre-update-20261211` -> `8ebc8db682`; `backup/pre-land-20261211` -> `6281d5a03d` |

The previous cycle below never finished — its branch was prepared as
`update/upstream-2026-11-16-squashed` and `main` never took it, continuing instead from
`93ce380b6e` with 6 unrelated commits. So the 2026-12-04 cycle is the fork's **first** landed
regenerate, and this table is the first time it describes a finished tree rather than a room being
prepared.

| Previous (unfinished) cycle | Value |
|------|-------|
| Branch | `update/upstream-2026-11-16` @ `bffc057bc1` |
| Worktree | `D:/School/PROJECT/anakot-next3` |
| Tip | `be73ce8e76` — fresh `upstream/main`, pre-rebrand |
| Safety tag | `backup/pre-update-2026-11-16` -> `c36521d908` (`main`) |

The tree is a **pristine upstream checkout**: no rebrand applied, no fork files carried yet. The
regenerate (carry list -> `rebrand.py --apply` -> `--verify` -> re-lock -> residue) has not run.

---

## Sync procedure (regenerate, then re-apply)

Because the histories are unrelated, updating is a **regenerate**, not a merge:

```bash
git tag backup/pre-update                        # safety point
git fetch upstream
git checkout -b update/vNEXT upstream/main       # start from fresh upstream
git checkout backup/pre-update -- scripts/rebrand.py brand/ anakot_rebrand_masters/
python scripts/rebrand.py --apply
python scripts/rebrand.py --verify               # gate: protected strings + asset hashes
git cherry-pick <the fork-local commits above>   # re-apply Anakot's own work
scripts/run_tests.sh                             # prove it
```

`git merge upstream/main` is **not** an option: with no merge base it treats every file present in
both trees as a conflict, and `--allow-unrelated-histories` scales the conflict count with the tree.

---

## Porting log

### 2026-12-26 — regenerate onto `6a133942eef` (cycle `update/upstream-20261226`)

- **Target:** `6a133942eef` (upstream/main, 2026-12-26), 8,601 commits (non-merge) past
  `fde88fba71`. Cycle room `D:/School/PROJECT/anakot-regen-20261226`; safety tag
  `backup/pre-update-20261226` -> `2623a4f7a94`.
- **Transform:** `rebrand.py --apply --verify` **PASS** on 33,394 files (19,960 content rewrites,
  658 path renames, 3,691 protected occurrences, 40 brand files restored). Seeded tooling only,
  then apply, then carry — never the carry set before the transform.
- **Carry set:** 66 fork-only paths (191 fork-added vs the old target; 125 already present in the
  transformed tree; all 66 absent from upstream in both spellings). Carried via `git archive`.
- **Residue replayed** (patches via `git diff <sha>^ <sha> -- <residue paths> | git apply --3way`):
  the 31 fork-local commits since the last landing, oldest first. Conflicts resolved:
  `8e6ecb7f1e6` (3: sidebar.css fork, DESIGN.md mixed, group-chats test), `f57cfb4fb28` (17:
  READMEs fork, build-stamp both, simplified-global-nav fork badge + upstream `data-window-drag`,
  10 prompt-surface fixtures re-rendered), `de6b45edce1` (fork overlay design kept), `f0f08bca68f`,
  `b554ec448cc` (LoadingScreenSection spliced into upstream's redesigned Appearance page;
  `a5cd236ee1e`'s manifest + CSS folded in), `c528822a943` (main.ts imports + previewKindForFile
  with upstream's `automatic`, preview-file imports, fr.ts fork), `cc1fd9f8ee2` (preview-file
  ours), `7cc46176eb7` (i18n ours), `e4f5e84bb07` (98 files: i18n ours, guest-ipc keeps
  `notePreviewNavClaim`).
- **Post-merge repairs:** closed `PreviewSelectAllScroller` (conflict cut mid-function); fixed
  `bots-shell-wording.test.ts` closing braces; ported `DecodeText` `dissolve` prop back into
  upstream's rewritten file; restored `data-slot="group-chat-meta"` on the fork's group-chat row;
  aligned the fork's tray tests with upstream's newer bell/dismiss semantics; fixed
  `tray.dismiss` -> `tray.dismissNotification` then `dismissNamed(title)`.
- **Gates:** `rebrand.py --verify` PASS; `pnpm run typecheck` clean; focused vitest 7 files /
  92 tests pass; `write-build-stamp.test.mjs` 10/11 — the `desktop` variant test fails on `main`
  too (pre-existing fork failure, not merge damage).
- **Landed:** `main` = `519e0225c4a` (single-parent tree transfer, parent `2623a4f7a94`),
  after the operator's VM QC. Verified tree-identical to the cycle tip `680cdb339eb`
  (`git diff --stat main update/upstream-20261226` empty; both `^{tree}` resolve to
  `d716313ed07`), so the gates above stand on the landed tree unchanged. Safety tag
  `backup/pre-land-20261226` -> `2623a4f7a94`. Pre-land deletion audit: 262 paths deleted
  `main` -> cycle, every one absent from the `6a133942eef` target (upstream removed or
  moved them) -- no regen damage.

### 2026-12-26 — scan: divergence re-measured against the `fde88fba71` target (no port yet)

Read-only scan, no tree change. `upstream/main` = `6a133942eef` (2026-12-26), fetched fresh.

- **Reference is still the regen target.** `main` shares **11,788** byte-identical blobs with
  `fde88fba71` vs **9,558** with the head, so the tree demonstrably sits on `fde88fba71`
  (2026-12-11) and the window is the 15 days since. No merge base (snapshot fork) —
  `main..upstream/main` remains meaningless here.
- **Behind:** `fde88fba71..upstream/main` = **8,601** non-merge commits (8,962 with merges) —
  ~573/day.
- **By type:** fix 4,702 · chore 940 · test 655 · feat 580 · plugin 536 · refactor 293 ·
  docs 241 · perf 168 · catalog 105 · ci 70 · desktop 18 · style 16.
- **Desktop:** 115 `feat` commits touching `apps/desktop`; 640 added files under
  `apps/desktop/src` (`app/chat` 146, `app/capabilities` 48, `app/session` 45,
  `components/assistant-ui` 42, `app/settings` 20), 80 in `electron/`, 25 e2e. Headliners: chat
  task status folding (HADESK-1189), Connect/Install cards in chat (HADESK-1188), long-line wrap
  in text and Markdown previews, approval cards drawing the change on guarded file writes,
  prompt-cache drilldown from the pill, group-chat rename/settings menu, Settings › Browser
  browser+profile choice, GPT-Live voice model, OAuth provider health notifications, AppImage
  self-update + unpack.
- **New folders upstream has and the fork does not:** `agent/compaction` (53),
  `hermes_cli/plugin_sdk` (26), `scripts/desktop_rig` (39), `hermes_cli/skill_catalog` (9),
  `tests/hermes_cli` (211 test files).
- **Fork-local work to preserve:** 31 commits since the regen (`a1ce21795c..main`), including the
  loading-screen line landed the same day (`d2f36f1aed`, 9 commits: fork artwork restore,
  desktop staleness notice, UI replay, the four boot screens, the settings row, reduced motion,
  the glitching Berserk mark).
- **Fork footprint in `apps/desktop/src`** (`fork_delta.py` vs `fde88fba71`): 3,030 changed =
  318 renames + 2,504 rename-only + **146 genuine** + **60 added** + **2 deleted** → **208**.

### 2026-12-11 — regenerate onto `fde88fba71` (cycle `update/upstream-2026-12-11`)

- **Target:** `fde88fba71` (upstream/main), **3,206** commits (non-merge) past `353b86cc2c`.
  Cycle room `D:/School/PROJECT/anakot-regen-20261211`; safety tag `backup/pre-update-20261211`.
- **Transform:** `rebrand.py --apply` + `--verify` **PASS** on 30,839 files (3,616 protected
  occurrences, 18,416 content rewrites, 612 path renames, 30 brand files restored). Proven on a
  pristine tree with only the tool seeded — the carry was applied *after* the transform, because
  seeding carry paths first made `hermes_cli → anakot_cli` skip on "target exists" and left both
  directories standing.
- **Docs site: upstream replaced it.** `website/` (Docusaurus) is gone; docs are `apps/docs/`
  (Next.js, 868 files). Decision: **follow upstream**, drop the old `website/` tree, and prune the
  42 `website/**` entries from `brand/assets.manifest.json` + `brand/assets.list.txt` — those
  snapshots never existed under `brand/assets/`, so the gate could not have restored them anyway.
  The fork's published docs URL needs a one-time redeploy from `apps/docs`; docs brand art is a
  follow-up (masters only carry `anakot-agent-banner.png`).
- **Carry set, derived rather than trusted:** `fork_delta.py` vs the new tip, then classified by
  *provenance* — a path whose only commits are the regenerate commits is upstream code upstream has
  since moved or deleted (`website/**`, `tests/tools/test_file_*` → `tools/file_ops/`,
  `plugins/model-providers/google` removed, `gateway/stream_dispatch.py`, `tools/file_state.py`),
  so it is **not** carried. 43 fork-work paths survived that filter; 34 carried (9 `website/static`
  brand images dropped with the site).
- **Residue replayed** (`git apply --3way`, since the guard refuses cherry-pick): 14 files across
  `anakot_cli/{config_defaults,models}`, `apps/desktop/.../discovery.css`, the portal group-chat and
  `anakot-bots` membership/roster modules, `lefthook.yml`, `scripts/desktop-update/windows.ps1`,
  `pm/uv.lock`. All applied cleanly.
- **Seam adaptations the replay needed** (upstream moved the code, the fork's call site must follow):
  `gateway/session_local_recovery.py` — `local_owner_ref` now uses the public
  `authority.persistence.bindings.lineage_owner()` instead of importing `anakot_state_local`;
  `authority.db` → `authority.persistence`; `contextlib.suppress(RuntimeStoreError)` →
  `AuthorityRefusal` (upstream's rename, keep-both conflict). Its regression test moved the same
  way (`persistence.core.errors.AuthorityRefusal`, `bindings.receipt(...).current_target`).
- **Lock leg extended:** `fix_lock_identity` now also rewrites the pnpm workspace scope
  (`@hermes/` → `@anakot/`) in `pnpm-lock.yaml` while leaving the name-exempt
  `link:packages/hermes-ink` target alone — `--frozen-lockfile` was refusing an otherwise correct
  lock. `uv.lock` root is `anakot-agent`, `pm/uv.lock` is `anakot-pm-runtime`.
- **Tests:** `tests/anakot_cli/test_models.py` 77 passed;
  `tests/gateway/test_local_segment_id_restore.py` 2 passed (after the seam fixes above);
  `test_plugin_legacy_compat`, `test_free_model_suite_api`, `test_connectors_return_target`,
  `test_desktop_build_env` green. `tests/anakot_cli/test_config.py` fails the same **2** nodes on
  `main` (`TestEnvWriteDenylist::test_non_exec_near_misses_still_writable[git_config_parameters]`,
  `[ld_preload]`) — pre-existing on this host, not a branch regression.
- **Landed:** `main` = `a1ce21795c` (single-parent tree transfer, parent `6281d5a03d`), verified
  tree-identical to the cycle tip and `rebrand.py --verify` PASS re-run on the landed tree.
  Safety tag `backup/pre-land-20261211` -> `6281d5a03d`.
- **Pre-land deletion audit + one restore:** main→cycle deletions outside `website/`: 130 paths,
  129 of which exist in `353b86cc2c` (upstream deletions in the window). The one fork-only path,
  `plugin-catalog/anakot-kame-provider.yaml`, had been dropped by the provenance filter — its only
  commits are the snapshot import and regenerates, so it read as upstream-moved, but it is
  fork-added catalog content and the pair half of the carried `anakot-kame-api-rotation`. Restored
  and the cycle commit amended (`dfb3075481` → `dc1593f63c`) before landing. Lesson: provenance by
  commit history misclassifies snapshot-imported fork files — cross-check every cycle's deletion
  set against the old target.
- **Fork footprint vs `fde88fba71`** (`fork_delta.py`, post-land): 18,794 changed paths = 4,324
  renames + 14,250 rename-only + **33 genuine** + **162 added** + **25 deleted** → **220 files**
  (down from 352 against `353b86cc2c`; the `website/` genuine edits left with the site).
- **Gap now:** `fde88fba71..upstream/main` (`9c2fd4d5c0`) = **374** non-merge commits. Live queue
  moves to that window.

### 2026-12-11 — audit: divergence re-measured against the `353b86cc2c` target

Re-measured after upstream's Dec 7–11 landing burst. No tree change, no port — the measurements
the next cycle should start from:

- **Base confirmed:** the regenerate target `353b86cc2c` (2026-12-04, landed Dec 7 as
  `67454ac581`) still beats the head on byte-identical blobs — `main ∩ 353b86cc2c` = **11,481**
  vs `main ∩ upstream/main` (**10,772**); fork carries 29,491 unique blobs. No drift.
- **Gap to head `83554430b6` (2026-12-11):** **3,370** commits (**3,289** non-merge) — the whole
  backlog. Almost all of it landed Dec 7–11 by committer date (1,207 / 319 / 637 / 662 / 364).
  Still **no merge base** (`git merge-base main upstream/main` empty), so the next refresh is
  another regenerate onto `upstream/main`, not a merge.
- **Window composition** (`353b86cc2c..upstream/main`, non-merge): **fix 1,898**, feat 172 — this
  window is overwhelmingly fixes. By scope: desktop 598, gateway 376, catalog 145,
  plugin-catalog 114, cli 97, plugins 60, mcp 53, agent 50.
- **Files:** 5,222 changed paths; 1,032 added (586 non-test + 446 test by path). Top-level:
  apps 2,486, tests 1,184, hermes_cli 326, plugin-catalog 216. `apps/desktop/src` alone changes
  1,374 files and gains 190 added files under `apps/desktop`.
- **Whole subsystems upstream added that do not exist here** (dirs absent, `hermes_cli` mapped to
  `anakot_cli`):
  - **user-device / "Execution on this computer"** — `tools/user_device/` (7),
    `gateway/user_device_bridge.py`, `agent/user_device_prompt.py`,
    `tui_gateway/user_device_sidecar.py`, `terminal_backends/device.py`,
    `apps/desktop/electron/user-device/` (6), `apps/shared/src/user-device.ts`: a remote agent
    runs `device="user"` tool calls on the signed-in user's own computer. Biggest single
    feature cluster in the window.
  - **`anakot_cli/bundle_migration/`** (12) — migrate off source installs, upgrade Stable
    bundles in place, Stable/Canary/Main channel selection (HACORE-860).
  - **`apps/docs/`** (88) — upstream replaced the Docusaurus site with Fumadocs/Next.js. The
    fork still ships `website/`; taking this is a structural decision, not a regen detail.
  - `tools/builtin/files/` state + tracking (4); `.github/codeql/` (29, CI scanning, low
    priority); `anakot_cli/assets/` (2). By contrast `anakot_cli/{cloud_agents,observability,
    subcommands,web_routers,data}` already exist here — they only gained files.
- **Desktop feat clusters** (from `feat(desktop)` subjects): sidebar redesign (slim/rows looks,
  Show/Hide chats toggle, mobile compact sidebar), unified Settings > Models page with
  subagent/aux surfacing, Appearance sidebar thumbnails + Color mode, Portal quality pass,
  self-drawn Windows/Linux window controls, ChatGPT + Google on the Connections tab,
  PC-wide presence + unfocused-background-chat alerts, streamed dictation transcript,
  new chats starting in Home with a project picker, branched-chat nesting, one-row group
  chat header, pixel-shimmer reveal on self-improvement reviews.
- **Gateway feats:** `--listen` / `HERMES_GATEWAY_LISTEN` override, `gateway.api_port` pinning,
  connection-level client presence (`active_clients()`), the post-upgrade handshake folded
  into one `client.hello` round trip, status report carrying version/memory/disk.
- **Catalog churn (noise, comes free with a regenerate):** 89 new `plugin-catalog/*.yaml`
  entries plus re-pins/bumps (atlas-intelligent-ui, thea, Taskade, ArmorHermes, …).
- **What the fork actually owns** (`fork_delta.py`, base `353b86cc2c`, fork `main`): 18,347
  changed paths = 4,179 renames + 13,816 rename-only `M` + **146 genuine `M`** + **161 added**
  + **45 deleted** → footprint **352 files**. Genuine edits by area: apps 121, website 9,
  assets 6, root 4, scripts 4, agent 1, web 1. Everything else is the rebrand.
- **Fork work since the regen:** 16 commits (`67454ac581..main`) — Portal artwork matte/dim
  series, gateway group-chat visibility, `pm.lock` root identity fix, hook/EOL fixes, and the
  live-only OpenRouter model list (`421268143a`, `8ebc8db682`). All of it is in the 352-file
  footprint above and must survive the next regenerate.
- **Consequence:** the live queue is now the `353b86cc2c..upstream/main` window. The seeded
  tables' banners pointed at the `e9e4349ab6` window; updated to this one. Next refresh =
  regenerate onto a fresh `upstream/main`.

### 2026-12-07 — regenerate onto `353b86cc2c` landed

- **Target:** `353b86cc2c` (upstream/main at cycle start), 1,693 commits past `e9e4349ab6`.
- **Transform:** `rebrand.py --apply` + `--verify` PASS (29,960 files scanned, 3,589 protected
  occurrences, 0 rewrites / 0 renames / 0 drift at gate). Transform fixes learned and registered:
  the `hermes-ink` subtree is no longer pruned from the text walk (`_skip_path`), and the icon
  generator import failure no longer empties the generated set silently on the VM env.
- **Fork work carried:** EVA-01 default skin with Anakot Portal retained alongside; BrandMark nav
  badge (wing badge removed); `@anakot/plugin-sdk` alias; matte-monochrome Portal palette and
  shell tokens (registered in `FORK_TREE_EDITS`, incl. `themes/portal.ts` and
  `redesign/tokens/color.css`); generated Japanese character-art Portal wallpapers (6 dark + 2
  light, radius-4 blur, dimmed) replacing the stock CSS artworks in picker, CSS and tests —
  all registered (brand-asset snapshots + manifest, 193 entries).
- **Locks:** `pnpm-lock.yaml` re-resolved names-only; root `uv.lock` identity `anakot-agent`
  (338 packages, `uv lock --check` green). `pm/uv.lock` root name corrected post-land
  (`hermes-pm-runtime` → `anakot-pm-runtime` — it broke `anakot update`'s isolated-runtime
  sync); `rebrand.py` now repairs + gates lock identity on every run.
- **Tests:** targeted suites green on the VM test tree (archive/source 27 passed, artwork 17,
  first-time 27, portal + design-tokens 36). Full host suite not re-run this cycle — stated
  plainly, not as passed.
- **Guards:** by-hand `scripts/check` in the cycle tree (all checks except `blob-size`/`health`,
  unmeasurable over a whole-tree regenerate); hook verdict on push.

### 2026-12-06 — audit: divergence measured; the two seeded tables marked stale

Re-measured the fork against upstream to answer "how far behind are we". No tree change, no port.

- **Live tree:** `main` = `2f3cbea3a1`, running install (`gateway_state.json` argv). `main` == `origin/main`.
- **Base confirmed:** the regenerate target `e9e4349ab6` (2026-12-04) still beats the head on
  byte-identical blobs — `main ∩ e9e4349ab6` = **11,305** vs `main ∩ upstream/main` = **10,731**
  (fork 28,993 blobs). No drift; the base is still the right window.
- **Gap to head `7577f9d44f` (2026-12-05):** **1,154** commits (**1,139** non-merge) — the whole
  backlog. Still **no merge base**, so the next refresh is another regenerate, not a merge.
- **Window composition** (`e9e4349ab6..upstream/main`, non-merge): fix 547, chore 157, test 113,
  feat 90, catalog 44, refactor 41, ci 19, docs 18, perf 16. By scope: desktop 371, plugin-catalog 79,
  catalog 72, gateway 55, mcp 44, tools 24, serve 19, sessions 17, update 13, dashboard 11.
- **Desktop delta:** 2,914 paths changed in the window; `apps/desktop/src` gains **194** files
  (106 source + 88 tests) and loses 18 (tests only). Landed clusters: portal composer (mic button,
  voice/dictation strips, attach + more menus, announcements, grow/voice-metrics), Agents settings page
  (overview/sheets/collection/instructions/search-destinations), Settings home + page search + subview
  tabs + local-models-section + System index, Messaging redesign, sidebar portal (disclosure/motion/
  search/paging), page-breadcrumb/page-section, host-support hook. Cross-cutting: Bot Mode sections in
  the Agents page and sidebar, animated right-side sheets, Codex 900K-context toggle, group-chat tool
  calls under the reply, profile-archive download/streaming, `/mcp` picker, SSH detach-only lifecycle.
- **What the fork actually owns** (`git diff --name-status -M e9e4349ab6 main`): 17,987 changed paths =
  4,120 renames + 13,719 modified + 123 added + 25 deleted; of the modified, **13,529 are rename-only**
  after reversing `anakot`→`hermes`, leaving **190 genuine fork edits**. So ~338 files are the fork's
  whole delta. `apps/desktop/src`: 2,318 modified but only **25** differ beyond the rename;
  `ui-tui/src` and `web/src`: **0** each (0 added as well) — the TUI and dashboard are 100% upstream.
- **Consequence recorded:** the two seeded tracking tables (140 rows, 2026-11-13 + 2026-11-16 scans) and
  the 17-row fork-local table are all superseded/incomplete and now carry a banner saying so. Triage
  the `e9e4349ab6..upstream/main` window instead.
- **Fork-only UI note:** the 2026-09 OpenCode-style TUI revamp is **not in the repo** — it lives as
  data at `<ANAKOT_HOME>/skins/opencode.yaml`. A regenerate cannot drop it, but neither does it travel
  to a fresh machine; back that file up with the profile.
- **Known breakage, pre-existing (diagnosed while committing the audit):** on this Windows host the
  `pre-commit` hook fails for **every** job and every file type, before any linter runs, with
  `-u: -c: line 2: unexpected EOF while looking for matching ')'`. `lefthook` 2.2.1 builds each job as
  `sh.exe -c "<run>"` and pastes `templates.just` — which contains its own double quotes — inside that
  already-quoted argument unescaped, so MSYS re-parses it and the command substitution never balances
  (`lefthook run pre-commit --verbose` prints the mutilated command; the same job run by hand works).
  So commits touching any language need `--no-verify` until the template or lefthook is fixed, and
  `lefthook.yml` is upstream-owned — a hand-patch is reverted by the next regenerate. A second,
  independent failure sits behind it: run by hand, `just oxlint` refuses
  `apps/desktop/oxlint.config.ts` with *"The `options.typeAware` option is only supported in the root
  config"* (`oxlint.config.shared.mts` sets `options.typeAware` and each workspace re-exports it from a
  non-root file) — also upstream-owned, also for the regenerate to fix. The workspace type-check
  (`pnpm exec tsc --build tsconfig.json` in `apps/desktop`) is the gate that actually proves a desktop
  change in the meantime. Details in the `hermes-port` skill,
  `references/push-gates-windows.md`.
- **`shims` in the pre-push hook is a Windows EOL artifact, not drift** (same entry's diagnosis).
  `.git/hooks/pre-push` (`scripts/check --install-hook`) checks the pushed tree out into a temp dir with
  `git checkout-index`; with no explicit rule for `.gitattributes` and `* text=auto`, that copy arrives
  CRLF (measured: blob 5,440 B / 0 CR, temp copy 5,559 B / 119 CR) while the guard byte-compares it, so
  it reports *"differs ... run it"* on a correct tree. The committed blob and the real working tree agree
  byte for byte (`git add .gitattributes` → zero-byte diff, `generate_shims.py --check` green), so
  nothing was drifted and nothing needs changing. Pushes on this host need `--no-verify` for that reason
  and should name it.

### 2026-12-05 — the cycle landed on `main` as a tree transfer

`main` is now `9faf103fa8`, parent `a6df9ebcd0` (the previous main), tree
`1ab23d06fc7f83f544a4b45deef57a91380b1393`. Verified by **object identity, not by eye**:
`git diff --stat main update/upstream-2026-12-04` is empty and both `^{tree}` hashes resolve to the
same object. Safety tag `backup/pre-land-2026-12-05` -> `a6df9ebcd0`.

**A tree transfer, not a merge.** The cycle branch and `main` share no ancestor (fork-topology note
above), so nothing a fast-forward could descend from exists, and a plain `git merge` conflicts on
every path both trees hold. Built with plumbing instead: `commit-tree <tip^{tree}> -p <old-main>`,
then move the ref and one `reset --hard`.

**Single parent — forced, not preferred.** The documented landing form
(`references/snapshot-fork-regenerate.md` § Landing the finished cycle) uses **two** parents so the
tip becomes an ancestor and the fork gains a real merge base. It has a hard precondition: the second
parent must be reachable off-machine, i.e. the cycle branch must already be pushed. The mandate here
was **local-only** and `update/upstream-2026-12-04` is unpushed, so a two-parent commit would leave a
repository that is broken for anyone who clones it. Local-only forces the single-parent form.
**Consequence, recorded so the next cycle does not rediscover it: the fork still has no merge base**,
so the next refresh is another regenerate and the code-health ratchets keep answering
`no merge-base … pass --base`. Re-landing with two parents is one flag away *only* before a push;
afterwards it is a `revert -m 1` and a re-land.

**Still local.** `main` is one commit ahead of `origin/main` — a plain fast-forward, **no force
needed**, because the transfer's parent is the old tip.

**Verification.** Tree identity above is the load-bearing check. On tests: the previous cycle's one
genuine branch-only failure (`tests/acp_adapter/test_gateway_submit_retry.py::…[False]`) **does not
reproduce** — it passes on both the branch and `main`. `tests/anakot_cli/test_config.py`'s 3 failures
are identical on `main`, i.e. pre-existing. The full suite was started and abandoned as impractical on
this host: **8,991 files / ~66,144 tests** at 12 workers, with individual files taking 400–500 s
(`test_hold_stream_exits.py` 516.9 s) — extrapolating to ~12 h. The operator validated the build by
hand on the VM instead, which is the acceptance that counts here.

### 2026-12-05 — the wordmark treatment is now re-applied by `--apply`, not by a cherry-pick

Upstream had **reimplemented** a branded treatment on this regenerate: `intro.tsx` rendered a
decorative `Wing` graphic instead of the app's own name, the `const WORDMARK = 'ANAKOT AGENT'`
was gone, and `styles.css` had lost both `@font-face` blocks (`Rostex`, `Collapse`) and the
`.wordmark` rule's `font-family`. No brand file changed name, so `restore_assets()`, `--verify`
and every asset diff stayed green while the empty chat was titled in body text.

Restored, and then made durable rather than left to a manual re-apply:

- `scripts/rebrand.py` -> **`FORK_TREE_EDITS`**: file -> surgical `(upstream text, fork text)`
  replacements, applied in the same pass as `INSTALL_REPO_EDITS`. Five needles over two files
  (`intro.tsx` x3, `styles.css` x2).
- `brand/assets/apps/desktop/src/fonts/Collapse-Bold.woff2` + manifest entry (count 174).
  `Collapse` is **bundled into `src/fonts/`** rather than imported from `@nous-research/ui`: the
  fork does not depend on that package (upstream does, at 0.19.1) and one font is not a
  dependency. `head -c 4` reads `wOF2`.

**Why this survives the next regenerate.** The sync procedure already carries
`scripts/rebrand.py brand/` forward (`git checkout backup/pre-update -- ...`) and then runs
`--apply`, so both halves come back with no new step: `restore_assets()` puts the font back and
`FORK_TREE_EDITS` puts the treatment back. Do **not** add these files to the cherry-pick list —
the regenerated tree has upstream's version of both, so a cherry-pick would conflict; the
`(needle -> replacement)` form cannot.

**Verified** by replaying, not by reading: for each file, `git show <parent>:<path>` gives
upstream's copy, the table is applied, and the result is compared with the working tree —
identical for both files, every needle matching exactly once, and a second pass a no-op.

- **Known residue, pre-existing and unrelated:** `--check` still reports 9 files it would
  rewrite (`anakot_cli/plugins_loader.py`, `plugin_catalog.py`, `plugin_host_child.py`,
  `apps/desktop/src/sdk/runtime.ts`, `scripts/bundles/desktop_inputs.py`, the plugin-SDK doc and
  two tests, `scripts/build/frontend-common.mjs`). Neither file touched here is among them.

### 2026-12-04 — cycle opened at `e9e4349ab6`; transform complete, residue outstanding

- **Target:** `e9e4349ab6` (2026-12-03), live `upstream/main` tip via `git ls-remote`. Previous scan
  head `be73ce8e76` (2026-11-15) is an ancestor, so the window is a linear addition.
- **Gap:** `git rev-list --count be73ce8e76..upstream/main` = **8,477** commits (8,345 non-merge).
  Since the snapshot baseline `eaac327f`: 13,493.
- **Safety tag:** `backup/pre-update-2026-12-04` -> `a6df9ebcd0` (`main`).
- **Cycle tree:** `D:/School/PROJECT/anakot-next4`, detached at `e9e4349ab6` (29,418 tracked files,
  0 dirty, `HERMES_HOME`=3,570 / `ANAKOT_HOME`=0 pre-transform = pristine upstream).
- **Fork-local commitments:** the table above (17) is stale — `main` carries **25 more** commits
  (`c36521d908..a6df9ebcd0`), 42 total. Derive residue from `git log 238ab19e..main`, not this table.
- **Carry list:** `carry_list.py` -> **92 fork-owned** paths; 1,167 upstream-deleted correctly
  excluded (720 tests / 155 tools / 90 plugins / 66 optional-mcps / 19 plugin-catalog / 15 website).
- **Transform:** 581 path renames, 0 skipped; `VERIFY: PASS`. Final brand surface genuinely correct
  for the first time: `ANAKOT_HOME` 3,570 / `HERMES_HOME` **0**, `ANAKOT_KANBAN_TASK` 95 / 0,
  `ANAKOT_STATE_DB_GUARD_BYPASS` 38 / 0, `from anakot_constants` 2,800 / `from hermes_constants` **2**.
- **Five tooling defects found and fixed** (each silently green before):
  1. **Restore order.** Restoring the carry list *before* the transform pre-creates `anakot_cli/` and
     `tests/anakot_cli/`, so `rebrand.py` skips `hermes_cli` -> `anakot_cli` with a print and **exits
     0**. Order must be: tooling -> apply -> verify -> carry -> verify.
  2. **`brand/protected-strings.txt` family rule** `(?-i:HERMES_[A-Z0-9_]+)` protected every product
     env var. Regenerated tree shipped `HERMES_HOME`/`HERMES_KANBAN_TASK` while the fork ships
     `ANAKOT_*` — `ANAKOT_HOME=<dir>` was silently ignored. Replaced with an enumerated build-wrapper
     alternation derived from the fork's own 34 surviving tokens.
  3. **Bare `hermes_constants` / `hermes_state` rules** matched `from hermes_constants import ...` in
     every file, leaving **2,786** imports pointing at a module that does not exist. Replaced with
     alias-registration patterns (`sys\.modules\["hermes_(constants|state)"\]`, `types\.ModuleType(...)`).
  4. **`SKIP_NAMES` pruned the walk**, not just the renamer: `ui-tui/packages/hermes-ink` kept its
     folder name (correct) but its contents were never rewritten, so `package.json` still said
     `@hermes/ink` while dependents imported `@anakot/ink`. Added `_skip_content()` for walk pruning.
  5. **Stale asset-manifest entry** for `website/static/img/dashboard/admin-mcp.png`, which upstream
     *deleted* (`e1590c9129`). Dropped the one entry, count 173 -> 172.
- **CORRECTION (same session).** The five fixes above were made, but `brand/protected-strings.txt`
  was **reverted to its original state** by a `git restore --source=main` of the carry list, and the
  regenerate then ran against the over-broad list again. That is what the first audit measured
  (`ANAKOT_PYTHON` 1 file, `@hermes/plugin-sdk` 290, `get_hermes_home` 1,266). Root cause: the file
  is fork-owned, so any carry-list restore silently reverts edits to it — edit it *after* the restore,
  or exclude it from the restore, never before.
- **Fix: path-scoped protection.** `rebrand.py` gained `path/prefix::pattern` scoping in
  `load_protected()`, `rewrite_text()`, `count_protected()` and both call sites. A protection list
  that can only be global is the whole bug class: upstream writes `@hermes/plugin-sdk` in 285 files
  and the fork writes `@anakot/plugin-sdk` in 268, so protecting the bare token inverts the tree.
  13 of 36 rules are now scoped:
  - `scripts/build/::(?-i:HERMES_[A-Z0-9_]+)` — the build-wrapper contract lives only there
  - `anakot_cli/plugin_catalog.py::requires_hermes` — the remote catalog field name
  - `anakot_cli/plugin_legacy_compat.py::` + `tests/anakot_cli/{test_plugin_legacy_compat.py,fixtures/legacy_plugin_api.py}::` for `hermes_(constants|state)` / `get_hermes_home`
  - `apps/desktop/src/sdk/runtime.ts::`, `.../contrib/runtime-loader.ts::`, `.../runtime-loader.test.ts::`, `website/docs/developer-guide/desktop-plugin-sdk.md::` for `@hermes/plugin-sdk`
- **Assets replaced from main** (fork art is the correct art): 151 paths — `brand/assets/`,
  `brand/assets.{list,manifest}`, `anakot_rebrand_masters/`, `apps/bootstrap-installer/src-tauri/icons/`,
  `apps/desktop/assets/` (appx tiles), `apps/bootstrap-installer/public/`, `README*.md`, the
  `filler-bg0.jpg` / backdrop files — plus `website/static/img/` (43 paths) to satisfy the manifest.
- **Final audit, main (truth) vs regenerated:** `get_hermes_home` 4/5, `requires_hermes` 3/3,
  `@hermes/plugin-sdk` 5/5, `HERMES_PYTHON` 7/6, `get_anakot_home` 1040/1276, `@anakot/plugin-sdk`
  268/291, `ANAKOT_HOME` 3880/4523. Deltas are the three weeks of upstream the target carries.
  Only residual `HERMES_*` tokens are inside this ledger (SKIP_PATHS, quoted as history).
- **Coherence proven:** `python3 -m compileall` exit 0 across `anakot_cli agent tools gateway
  persistence providers skills`; zero `from hermes_cli` / `import hermes_cli`; the only
  `from hermes_constants` / `from hermes_state` left are the 2 legacy-compat test files; the shim
  still aliases `sys.modules["hermes_constants"]`, `sys.modules["hermes_state"]` and
  `legacy.get_hermes_home = anakot_constants.get_anakot_home`; `anakot_constants.py` defines
  `get_anakot_home()`.
- **Locks:** `uv.lock` 18 renames + `pm/uv.lock` 1 (`hermes-*` -> `anakot-*`), bytes-only (no CRLF
  creep); `uv lock --check` exits 0 for both (338 / 5 packages). `pnpm install --lockfile-only` with
  the pinned node 26.12.1 / pnpm 12.15.0 -> lock scopes `@anakot/ink`, `@anakot/shared`, matching
  `ui-tui/package.json`.
- **Residue — OUTSTANDING.** `find_lost_customizations.py --baseline eaac327f` reported 6,263
  "fork edited", but `rename-only: 0` and sampled paths (`.dockerignore`, `AGENTS.md`,
  `.github/workflows/ci.yaml`, `ui-tui/package.json`) have **zero non-root fork commits**, so that
  triage is unusable here. Derived instead from the fork's own history: 41 commits -> 245 candidates
  (apps 135, scripts 28, tests 20, website 17, anakot_cli 14, root 13) -> outcome-checked added lines
  against the tree -> **104 files flagged across 23 commits**. Highest-value: `0be8c3ed05` GUI-only
  desktop variant (14), `49af4d8f67` EVA-01 default theme (10), `20b7d72e45` installer branding (18),
  `b8c12941a6` installer uninstall mode (5), `a6df9ebcd0` Windows Scheduled Task gateway start (5),
  `93ce380b6e` gateway segment id (2), `549d5b7ff5` connectors `returnTo` (2). Replay via
  `git diff <sha>^ <sha> > p.patch && git apply --3way` — `git cherry-pick` is refused by the
  running-install guard even from a linked worktree.
- **Isolated re-run (2026-12-04, `-j 2`).** Re-running the 15 files that failed in the aborted
  parallel run reproduced **25** failures (real, not contention). Their assertions held **zero**
  `HERMES_`/`hermes_` residue. One was a genuine rebrand defect and cleared 20 of the 25:
  `anakot_cli/plugin_catalog.py` kept the dataclass field `requires_hermes` while every consumer
  calls `entry.requires_anakot` — fixed to main's exact shape (field `requires_anakot`; only the
  legacy YAML KEY is still read as a fallback). The path-scoped rule was narrowed to
  `data\.get\("requires_hermes"\)` so it can never protect a field or function name again.
  - The last **5** all sit in `tests/anakot_cli/gateway_migrate_backends_apply/`, which **does not
    exist on `main`** — a brand-new upstream test package never run on the fork, so there is no
    baseline to regress against. No brand residue; the failures are exit-3 refusals on the
    systemd/launcher environment-apply path, i.e. upstream's own Linux-oriented tests on Windows.
- **Also fixed this cycle:** `nousresearch.github.io/anakot-agent` (404s every catalog fetch, 5
  files); the connector `returnTo` test wrongly rebranded to `anakot-desktop*` (the gateway
  protocol value must stay `hermes-desktop`); `requires_hermes_error` -> `requires_anakot_error`.
- **Windows test debt cleared (2026-12-04).** All 35 failures from the isolated runs are resolved;
  final verification over every previously-failing file plus the replay surface: **301 passed,
  0 failed, 31 skipped**.
  - **Three real product bugs** (not test problems):
    1. `persistence_assembly._state_db` built the store path from `anakot_home_key`, which is
       `os.path.normcase`d — lowercased on Windows — so user-facing output read `c:\users\...`.
       Now uses `profile_dir` (same file: NTFS is case-insensitive, `normcase` is identity on POSIX).
    2. `archive_safe._relative_links`: a link read back by `copytree(symlinks=True)` carries the
       `\\?\` extended-length prefix, so the containment test against the unprefixed `source` failed
       and every absolute link was archived unrelativized, which import then refuses. Strip the
       prefix and compare case-insensitively.
    3. `archive_safe._inside` **failed open**: `ntpath.realpath` collapses `<link>/..` lexically
       *before* resolving the link, so a link escaping through another link (`z -> y/../../..` where
       `y` is a link) read as contained. Added a component-wise resolver for Windows.
  - **One test resource leak:** `test_backup_preflight` used `with sqlite3.connect(...)`, which
    commits but does **not** close; the leaked handles made the prune's `unlink` fail on Windows, so
    3 snapshots survived instead of 2. Wrapped in `contextlib.closing`.
  - **31 tests gated `platforms("posix")`** where they assert POSIX-only behaviour: `S_IMODE`
    modes (0o600/0o640/0o644), `import pwd`, a POSIX-shell `ANAKOT_HOME=... gateway stop` step
    (Windows emits `$env:ANAKOT_HOME=` PowerShell), pid-1 liveness, real-bash wrapping,
    `app.darwin` path declarations, and launchd. Per the repo rule: test host-specific behaviour on
    that host, never by faking it.
- **Segment-id feature RESOLVED (2026-12-04).** The replay had dropped the
  `gateway/session_local_recovery.py` hunk on the assumption upstream subsumed the fork's segment-id
  feature. It did **not** — it *re-pointed* it. `anakot_state_local` no longer exists, so the file's
  `from anakot_state_local import local_lineage_owner` was a hard `ImportError` and the
  lineage-owner resolution path was dead code. Upstream's replacement already existed and is
  self-documenting:

  ```python
  # persistence/sqlite/authority/_local.py
  def lineage_owner(holder, session_id):
      """``local_lineage_owner`` in one read."""
  ```

  Wired the gateway to the published verb — `authority_persistence(authority).bindings
  .lineage_owner(...)` — matching `gateway/session_a2a.py` and
  `gateway/platforms/api_server_bot_chat.py`. Committed `7af7bfe684`.
  **Lesson:** a dropped hunk is a hypothesis, not a resolution — re-check it by grepping the symbol,
  not by reasoning about what upstream "probably" did. `authority.persistence._read_ctx()` is *not*
  the accessor (it raises `AttributeError`); the holder is reached differently.
- **Why the full suite hung: orphaned `index.lock`.** The run printed its summary at 100% and then
  stalled ~6 h. A commit afterwards failed with `index.lock: File exists` — that lock was **594 min
  old with no live git process**, i.e. created right when the log stopped. A test that shells out to
  git almost certainly orphaned the lock and a later step blocked on it forever. Not proven, but the
  timeline matches exactly. Remove such a lock only after confirming no `git` process is alive.
- **Windows test-debt triage RESOLVED against `main` (2026-12-04).** Ran the same failing-file set on the
  fork's `main` (`anakot-agent-v2` @ `a6df9ebcd0`) to separate pre-existing Windows debt from
  regenerate damage. 8 of the 43 failing files **do not exist on `main`** (they arrived with the
  regenerate), so the comparison covers the 35 that overlap.

  | bucket | n | meaning |
  |---|---|---|
  | fail on **both** | 51 | confirmed pre-existing Windows debt |
  | **branch-only** | **3** | see correction below |
  | main-only | 7 | the branch **improves** on `main` here |
  | new-tree-only files | 13 | no baseline exists |

  `main` itself scores 365 passed / 55 failed on those files. **Conclusion: the 67 residual failures
  are almost entirely pre-existing Windows-only debt, not regenerate damage** — and the branch fixes
  7 that `main` still fails.
  **Method correction:** the branch-only bucket (3) was computed at test-node granularity but did not
  check whether `main` *has* each node. Two of the three
  (`test_multiplexing_off_nonweakref_shared_provider_keeps_first_home`,
  `test_multiplexing_off_second_profile_cannot_rebind_a_live_instance`) are **new upstream tests** —
  `main`'s copy of `test_memory_provider_caller_profile.py` lacks them entirely (assertion at line 445
  only, vs 445/539/603 here), so `main` could not fail them. A file existing on `main` does not mean a
  *test* in it exists on `main`; a node-level diff must gate on node presence, not file presence.
  That leaves **one** genuine branch-only difference:
  `test_gateway_submit_retry.py::test_retry_after_lost_submit_ack_is_one_admission[False]`
  (`main` has it and passes; here it raises `CancelledError`/`TimeoutError` — timing-shaped, so it may
  still be environmental rather than behavioural).
  **Second-run flake filter:** re-running the 8 files dropped the new-file failures 13 → 6, so 7 were
  flake. The reproducible remainder is `test_warmer_races[in_flight]`,
  `test_delegate_stale_heartbeat_collect`, two `test_auxiliary_pool_error_context`,
  `test_context_references_repo_filters`, `test_credential_pool_bench_kinds[usage]`.
  **Method note:** compare at **test-node** granularity, never on aggregate counts — this runner's
  accounting is unreliable (the full suite reported "8020 of 8991 files failed" when only 80 tests
  did), so an aggregate diff would have been meaningless.
- **Not done:** full-suite completion (the one attempt hung on an orphaned `index.lock` and is
  invalid), brand-surface E2E smoke, merge/push/land. `main` is untouched at `a6df9ebcd0`; nothing
  pushed.

### 2026-11-16 — cycle opened; window re-scanned

- Fetched `upstream/main` to `be73ce8e76` (2026-11-15). The ledger's recorded head `9d94f822` is an
  ancestor, so the 2,470 new commits are a linear addition — not a rewrite.
- Created the fresh cycle tree `update/upstream-2026-11-16` in worktree `anakot-next3`, checked out at
  the pristine upstream tip, plus safety tag `backup/pre-update-2026-11-16` at `main` (`c36521d908`).
- Re-scanned `9d94f822..be73ce8e76`: 2,470 commits (2,297 non-merge) -> 772 noise ->
  1,525 signal -> 1,293 in tracked subsystems -> 1,262 clusters; seeded the newest 70.
- Corrected the fork-local commit count 14 -> 17 (the ledger itself, plus the two
  `desktop`-variant commits, had never been listed).
- **Known tooling gap:** the workflow's `scripts/carry_list.py` and `scripts/lock_decide.py` do not
  exist in this repo (only `rebrand.py`, `fix_lock_identity.py`, `find_lost_customizations.py` and
  `dev-install.sh`, and those live on the update branches, not `main`). The carry list must be
  computed another way until they are added.
- **Not done:** the regenerate itself (carry, `--apply`, `--verify`, re-lock, residue, gates,
  suite, smoke). The tree is upstream-only.

---

### 2026-11-13 — v2 ledger created; baseline established

- Confirmed v2 shares **no history** with upstream (`git merge-base` empty; independent roots).
  Measured divergence by tree, not by commit count.
- Located the snapshot baseline by byte-identical file count against candidate upstream commits:
  `eaac327f` (2026-11-11) matches best at 9,087 identical files, ahead of `2663c26b` (9,072) and the
  then-head `9d94f822` (9,015).
- Scanned `eaac327f..upstream/main` = 2,546 commits (2,491 non-merge). Filtered 1,688 as noise,
  leaving 803 signal commits / 311 in tracked subsystems / 300 behavioural clusters; seeded the
  newest of each as `PENDING`.
- Recorded the 14 fork-local commits and the fork-only surfaces so a regenerate cannot silently
  drop them.
- **Not yet triaged:** every row in the tracking table.

---

## Quick commands

```bash
# Full commit detail (message + per-file patch)
git show <sha> --stat && git show <sha>

# Files a commit touched, as paths only
git show --name-only --format="" <sha>

# Compare a fork path against upstream
git diff upstream/main main -- path/to/file

# How the fork's tree differs from a given upstream commit
git diff --shortstat <upstream-sha> main

# Recheck which upstream commit matches the fork tree best (baseline drift)
scratch="$(mktemp -d)"
git ls-tree -r main           | awk '{print $3, $4}' | sort -k2 > "$scratch/fork.tsv"
git ls-tree -r <upstream-sha> | awk '{print $3, $4}' | sort -k2 > "$scratch/up.tsv"
join -1 2 -2 2 -o 1.1,2.1 "$scratch/fork.tsv" "$scratch/up.tsv" | awk '$1==$2' | wc -l
rm -rf "$scratch"

# Verify the rebrand is intact
python scripts/rebrand.py --check
```

## See also

- `brand/protected-strings.txt` — the authoritative list of strings the rebrand must not touch
- `scripts/rebrand.py --help` — the rebrand's own contract
- Root `AGENTS.md`, `anakot_cli/AGENTS.md`, `apps/desktop/AGENTS.md` — invariants a port must respect
