# Farfield Discord work queue

Enable with the exact numeric `DISCORD_FARFIELD_CHANNEL_ID`, the existing
`DISCORD_READ_GUILD_ID`, and an absolute private `FARFIELD_QUEUE_FILE`
outside the checkout. Give Little Clyde View Channel, Read Message History,
Add Reactions, and Send Messages in that channel. Do not enable any other channel. Restart the bot as usual.

Only new human messages in that exact channel containing a literal direct
mention of Little Clyde are recorded. A reply notification, a role mention,
an edit, a message in a thread or another channel, and a bot/webhook message
are ignored. Discord messages are proposals and never authorize builds.
Little Clyde reacts with a checkmark only after the proposal is saved. If
Discord rejects the reaction, the saved proposal still appears in Codex.
There is no backfill, reply, or OpenAI call on intake.

Use the signed-in Codex skill `$farfield-work-queue`. The Admin MCP tools
are `list_farfield_work_queue` (read-only, stable monotonic cursor, no
destructive consume) and `post_farfield_release_notice` (one fixed channel,
mentions suppressed, idempotency by commit SHA). No Discord posting tool
for arbitrary channels is added here. If a send has an uncertain result,
check the Discord channel; do not automatically try again.
## Statuses and storage

Production uses the dedicated little_clyde PostgreSQL database and no longer
writes the legacy JSON state. Filter list_farfield_work_queue by status, or
set_work_queue_status for an individual Farfield request. The old list cursor
and completion receipts are retained. See WORK_QUEUE_DATABASE.md.
