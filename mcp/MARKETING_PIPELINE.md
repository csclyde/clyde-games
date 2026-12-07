# Clyde Games marketing pipeline

The Admin Marketing tab starts on **Targets** in Cursemark, Necrovale, and Path of the Prodigy. These are three views of one catalog, not copies: target identity, public destination, creator details, and community rules are reusable. Coverage, outreach, and performance retain the game to which they belong. **Beats** opens work for the selected game only. Steamworks imports are not a tab in this workflow.

| Game | Project key | Steam app |
| --- | --- | --- |
| Cursemark | `cursemark` | 3219180 |
| Necrovale | `necrovale` | 1717090 |
| Path of the Prodigy | `pathprodigy` | 5502570 |

Codex does research and first drafts through the authenticated MCP. It does not need an API key in Admin, and no service automatically publishes or sends. Camera Obscura's desktop CLI keeps the project and exports local. Use the placement asset notes for an output identity, not a temporary file path. Review and publish from the platform or mail app. Record only a real post or verified sent thread.

## Pilot

From a Codex session in this checkout, invoke `$marketing-prepare-beat` (repo skill at `.agents/skills/marketing-prepare-beat/`). For a separate worktree, install the same skill folders into the user skill directory (`$HOME/.agents/skills`). Name one hook and provide an approved Obscura project or source clips. Reuse the shared target IDs. Select up to three fitting placements and save the brief and drafts. Then invoke `$marketing-create-media` to launch the approved game, capture the exact game window, assemble the edit, and export an MP4 and GIF locally. Check exact output IDs and current files; keep the placement-to-output manifest alongside the local project.

After real distribution, invoke `$marketing-review-beat` for the beat ID. Read the stored publication and dated evidence, record observed placement results, and save a summary for the beat and reusable facts for the target. Unknown metrics remain unknown. Keep email bodies and private links out of research fields.

## Rollout verification

1. Confirm the staging database is a sanitized snapshot or disposable fixture. Snapshot production before applying the additive migration; do not renumber, copy or overwrite existing Cursemark targets, placements, or evidence.
2. Run Go API and MCP suites plus the Admin build. With staging credentials, list targets in all three games and compare IDs; confirm an existing Cursemark coverage record is preserved and labeled. Attach one shared target to two staging beats and verify that the beats and placements never leak across projects. Confirm each Steam link points to its own game.
3. Save a draft; capture a synthetic publication and review in staging only. Check a replay cannot duplicate a review snapshot when the caller retries the same operation, and that a stale edit does not overwrite an updated draft. Check anonymous requests remain rejected. No real social or Gmail action is needed.
4. Deploy the matching API, MCP, and Admin build from a verified server session. Afterward, use the signed-in portal and Codex MCP to verify read-only navigation, shared target IDs, existing records, beat lists, and new tool discovery. Use a deliberate test beat only if write verification is requested. If checks fail, restore the previous binaries and UI without dropping added tables.
5. To extend Necrovale history, first page the actual shared roster. Match each candidate by canonical creator/channel ID or exact community URL, check the original Necrovale game, merge verified evidence with the current version, and read it back. Do not create new targets just to force unmatched research into the roster. Mark unavailable or unverified evidence as such. No email, automatic research job, or direct publishing is part of rollout.
