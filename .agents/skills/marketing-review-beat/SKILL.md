---
name: marketing-review-beat
description: Manually review a published Clyde Games marketing beat and save verified position-by-position results and lessons for future beats and targets.
---

# Review a marketing beat

Run when Casey asks, usually a few days after distribution. This is not a scheduled watch, an outreach job, or permission to post again.

1. Discover connected Clyde Games marketing tools. Resolve the game and exact beat; use `pathprodigy` for Path of the Prodigy. Call `marketing_get_beat`, page all placements, and read each actual publication with `marketing_get_placement`. Keep unposted drafts separate. The shared target catalog does not make a Necrovale or Cursemark coverage result a Prodigy result. Record the game and placement observed; use cross-game history for fit, not attribution. If Casey asks to reconcile a send or post that already happened, establish the exact permalink or authorized Gmail sent record before saving it. No bulk mailbox scans or new messages.
2. For each published placement, check the exact source: Reddit displayed net score and comments, other platform analytics where authorized, creator replies and dated coverage, and verified Steam UTM results if available for this game and placement. Keep platform counts separate; record observation dates, evidence links, and whether figures are cumulative or windowed. No observed data is unknown, not zero. A reply or view count is not a sale. Do not count both cumulative snapshots or use aggregate stats for a different post, game, or window. For Steam, distinguish traffic, wishlists and purchases; do not infer demo downloads or interpret fresh or privacy-suppressed results as zero.
3. Use `marketing_list_reviews` to see prior observations and takeaways, then `marketing_save_placement_review` for dated observations and `marketing_save_beat_review` for the beat summary and target takeaways. Use the discovered schemas for exact fields. Retain prior observations when a new window does not supersede them. Use current versions and preserve earlier observations and existing research. A target takeaway should name the relevant angle, format, audience or timing evidenced by the observation, not just repeat its view count. Use compact reply facts only; never put email bodies, recipient addresses, private inbox links, or local media paths in evidence or target notes. Private sent-thread references belong only in the dedicated publication field.
4. Read back the saved changes. Return one sentence on what worked, one decision for the next beat, and any material unavailable evidence. If the running MCP lacks a required write tool, give a clearly marked unsaved findings summary rather than stuffing metrics into draft copy or pretending they were saved.

A review must never publish, send, archive, or overwrite primary records just to record findings.
