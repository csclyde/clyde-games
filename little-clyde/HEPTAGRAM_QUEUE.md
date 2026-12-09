# Heptagram Discord work queue

Set DISCORD_HEPTAGRAM_CHANNEL_ID to the exact #heptagram-dev channel ID in
DISCORD_READ_GUILD_ID. Set HEPTAGRAM_QUEUE_FILE to a private absolute path
outside the checkout, distinct from the Farfield state file. Little Clyde
needs View Channel, Read Message History, Add Reactions, and the existing
message-content intent. Restart the bot as usual.

Any human with access to that channel can submit a proposal: directly
mention Little Clyde and include the request in the message. Only new
top-level messages in the configured channel count. No thread, reply
notification, role mention, edit, bot/webhook message, or old history is
imported. A checkmark means the proposal was stored, not approved.

Use list_heptagram_work_queue in the authenticated Clyde Games Admin MCP
or the separate $heptagram-work-queue Codex skill. Its read cursor and
durable queue are independent of Farfield; neither read marks work done.
Heptagram has no automatic execution or posting capability.

## Statuses and storage

Production uses the dedicated little_clyde database on the existing PostgreSQL
service. Statuses are new, in_progress, complete, and wont_do. New is also the
reopen action. Use list_heptagram_work_queue with a status to filter the queue;
use set_work_queue_status with project heptagram and the exact message ID to
change one item. Neither call posts in Discord or touches Farfield.
See WORK_QUEUE_DATABASE.md for provisioning and migration.
