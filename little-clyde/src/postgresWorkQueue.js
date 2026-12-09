const WORK_STATUSES = new Set(["new", "in_progress", "complete", "wont_do"]);

function makePostgresQueue(pool, { project, guild, channel, label, releaseCommitBase, proposalFromMessage }) {
  const discordURL = id => "https://discord.com/channels/" + guild + "/" + channel + "/" + id;
  const itemView = row => ({ ...row, project, guild_id: guild, channel_id: channel, url: discordURL(row.message_id) });

  async function capture(message, botId) {
    const item = proposalFromMessage(message, botId, guild, channel);
    if (!item) return false;
    const conn = await pool.connect();
    try {
      await conn.query("BEGIN");
      // Transactional per-project cursor allocation. A client cannot read a later
      // sequence while an earlier write is still uncommitted.
      const scope = await conn.query(
        "SELECT last_sequence FROM work_queue_projects WHERE project=$1 AND guild_id=$2 AND channel_id=$3 FOR UPDATE",
        [project, guild, channel],
      );
      if (!scope.rowCount) throw new Error("Queue scope is not configured in PostgreSQL");
      const sequence = scope.rows[0].last_sequence + 1;
      const inserted = await conn.query(
        "INSERT INTO work_queue_items(project, sequence, message_id, author_id, author_name, posted_at, text) " +
        "VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (project,message_id) DO NOTHING",
        [project, sequence, item.message_id, item.author_id, item.author_name, item.posted_at, item.text],
      );
      if (inserted.rowCount) {
        await conn.query("UPDATE work_queue_projects SET last_sequence=$2 WHERE project=$1", [project, sequence]);
      }
      await conn.query("COMMIT");
      return inserted.rowCount === 1;
    } catch (error) {
      await conn.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      conn.release();
    }
  }

  async function list(after, limit, status) {
    const result = await pool.query(
      "SELECT p.last_sequence, coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.sequence) FILTER (WHERE i.sequence IS NOT NULL),'[]'::jsonb) AS items " +
      "FROM work_queue_projects p LEFT JOIN LATERAL (" +
      "SELECT sequence,message_id,author_id,author_name,posted_at,text,status,status_updated_at FROM work_queue_items " +
      "WHERE project=p.project AND sequence>$4 AND ($5::text IS NULL OR status=$5) ORDER BY sequence LIMIT $6" +
      ") i ON true WHERE p.project=$1 AND p.guild_id=$2 AND p.channel_id=$3 GROUP BY p.last_sequence",
      [project, guild, channel, after, status || null, limit + 1],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Queue scope is not configured in PostgreSQL");
    if (after > row.last_sequence) return null;
    const items = row.items.slice(0, limit).map(itemView);
    return { items, next_cursor: items.at(-1)?.sequence ?? after,
      has_more: row.items.length > limit, untrusted_content: true };
  }

  async function setStatus(messageId, status) {
    if (!WORK_STATUSES.has(status)) throw new Error("Invalid work queue status");
    const result = await pool.query(
      "UPDATE work_queue_items i SET status=$5,status_updated_at=CASE WHEN i.status=$5 THEN i.status_updated_at ELSE now() END " +
      "FROM work_queue_projects p WHERE p.project=$1 AND p.guild_id=$2 AND p.channel_id=$3 " +
      "AND i.project=p.project AND i.message_id=$4 RETURNING i.sequence,i.message_id,i.status,i.status_updated_at",
      [project, guild, channel, messageId, status],
    );
    return result.rowCount ? itemView(result.rows[0]) : null;
  }

  async function receipt(key) {
    const result = await pool.query(
      "SELECT n.status,n.message_id FROM work_queue_release_notices n JOIN work_queue_projects p ON p.project=n.project " +
      "WHERE p.project=$1 AND p.guild_id=$2 AND p.channel_id=$3 AND n.commit_sha=$4",
      [project, guild, channel, key],
    );
    const existing = result.rows[0];
    if (!existing) return null;
    return existing.status === "sent"
      ? { status: "sent", message_id: existing.message_id, url: discordURL(existing.message_id), duplicate: true }
      : { status: "uncertain" };
  }

  async function publish(client, commit, summary) {
    const key = commit.toLowerCase();
    const prior = await receipt(key);
    if (prior) return prior;
    const destination = await client.channels.fetch(channel);
    if (destination?.id !== channel || destination?.guildId !== guild || destination?.type !== 0 ||
        !destination.permissionsFor?.(client.user)?.has(["ViewChannel", "SendMessages"])) return { status: "unavailable" };
    const content = label + " update ready to pull\n\n" + summary + "\n\nCommit: " + releaseCommitBase + key;
    if (content.length > 2000) return { status: "invalid" };
    const claim = await pool.query(
      "INSERT INTO work_queue_release_notices(project,commit_sha,status) " +
      "SELECT project,$4,'pending' FROM work_queue_projects WHERE project=$1 AND guild_id=$2 AND channel_id=$3 " +
      "ON CONFLICT DO NOTHING", [project, guild, channel, key],
    );
    if (!claim.rowCount) return (await receipt(key)) || { status: "unavailable" };

    // Record the claim before the Discord request. Never retry an ambiguous send.
    const sent = await destination.send({ content, allowedMentions: { parse: [], repliedUser: false }, flags: 4 });
    await pool.query("UPDATE work_queue_release_notices SET status='sent',message_id=$3 WHERE project=$1 AND commit_sha=$2",
      [project, key, sent.id]);
    return { status: "sent", message_id: sent.id, url: discordURL(sent.id) };
  }
  return releaseCommitBase ? { capture, list, setStatus, publish } : { capture, list, setStatus };
}

module.exports = { makePostgresQueue, WORK_STATUSES };
