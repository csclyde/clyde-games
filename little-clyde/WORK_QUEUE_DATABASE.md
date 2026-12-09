# Little Clyde work queues

Use a dedicated PostgreSQL database (production: little_clyde) on an existing
private PostgreSQL instance. Run sql/work-queue.sql as the schema owner and
insert one work_queue_projects row per configured queue, with the exact guild
and channel IDs. Use a non-owner runtime role: SELECT and UPDATE(last_sequence)
on work_queue_projects; SELECT, INSERT and UPDATE(status,status_updated_at)
on work_queue_items; SELECT, INSERT and UPDATE(status,message_id) on
work_queue_release_notices. No DELETE, DDL or unrelated database grants.
Set the private WORK_QUEUE_DATABASE_URL; verify the private Docker network
endpoint if PostgreSQL is recreated. Do not publish the database port.

For a JSON-to-PostgreSQL cutover, stop legacy JSON writers, save a private copy
of both state files including receipts, and use:
    node scripts/import-work-queue.js /private/path/to/bot.env
An optional second file may contain known completed requests exported as
project, message_id, sequence, status, and commit. The importer only honors
complete for an exact matching item with a sent receipt for that commit.
The import is transactional and rerunnable, preserves the sequence and receipts,
and leaves source files untouched. It verifies conflicting copies rather than
overwriting them. After verifying counts, restart with WORK_QUEUE_DATABASE_URL.
No new requests are written to JSON in this mode. Do not roll intake back to
legacy JSON after new PostgreSQL writes until both copies have been reconciled.
Include little_clyde in database backups; keep dumps private.

Authenticated MCP:
- list_farfield_work_queue or list_heptagram_work_queue: all statuses by default.
  Optional status: new, in_progress, complete, wont_do. Scan from after=0 when
  reviewing current status, so an older reopened item is not missed.
- set_work_queue_status: pass project (farfield or heptagram), the exact
  message_id and one status. Use new to reopen. The update is idempotent and
  only changes the specified item. It never deletes or posts anything.
- Display each request using its per-project sequence (Farfield #2, Heptagram
  #2), never its row position in a filtered list. To resolve #N, read that
  project's queue with after=N-1 and limit=1, with no status filter. Only an
  exact sequence match identifies the message_id to update.
- Existing Farfield release notices retain their commit-keyed receipts and do
  not update the associated request's status.

The bot acknowledges new requests only after a committed insert. A Discord
message is a proposal, not authorization to run work or change the status.
