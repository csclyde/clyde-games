const fs = require("node:fs");
const dotenv = require("dotenv");
const { Pool } = require("pg");
const { WORK_STATUSES } = require("../src/postgresWorkQueue");

const id = /^[1-9]\d{16,21}$/;
const sha = /^[0-9a-f]{40}$/;
async function importQueues(pool, env, statusOverrides = []) {
  const guild = env.DISCORD_READ_GUILD_ID;
  if (!id.test(guild || "")) throw new Error("Invalid queue guild");
  const configs = [["farfield", env.DISCORD_FARFIELD_CHANNEL_ID, env.FARFIELD_QUEUE_FILE],
    ["heptagram", env.DISCORD_HEPTAGRAM_CHANNEL_ID, env.HEPTAGRAM_QUEUE_FILE]];
  if (configs[0][1] === configs[1][1]) throw new Error("Queue channels overlap");

  const client = await pool.connect();
  const counts = {};
  try {
    await client.query("BEGIN");
    for (const [project, channel, file] of configs) {
      if (!id.test(channel || "") || !file) throw new Error("Missing " + project + " migration settings");
      let state;
      try {
        state = JSON.parse(fs.readFileSync(file,"utf8"));
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        state = { items: [], notices: {} };
      }
      if (!Array.isArray(state?.items) || !state?.notices || typeof state.notices !== "object" ||
          Array.isArray(state.notices)) throw new Error("Invalid " + project + " migration snapshot");

      const scope = await client.query(
        "SELECT last_sequence FROM work_queue_projects WHERE project=$1 AND guild_id=$2 AND channel_id=$3 FOR UPDATE",
        [project, guild, channel],
      );
      if (!scope.rowCount) throw new Error("Database binding does not match the " + project + " Discord channel");
      for (const [index, item] of state.items.entries()) {
        if (item.sequence !== index + 1 || item.guild_id !== guild || item.channel_id !== channel ||
            !id.test(item.message_id) || !id.test(item.author_id) || typeof item.author_name !== "string" ||
            !Number.isFinite(Date.parse(item.posted_at)) || typeof item.text !== "string" || !item.text) {
          throw new Error("Invalid " + project + " item at sequence " + (index + 1));
        }
        const override = statusOverrides.find(x => x.project === project && x.message_id === item.message_id && x.sequence === item.sequence);
        // A local completion can migrate only if its exact commit also has
        // a previously recorded, successfully sent completion notice.
        const status = override?.status === "complete" && sha.test(override.commit || "") &&
          state.notices[override.commit]?.status === "sent" ? "complete" : "new";
        const args = [project, item.sequence, item.message_id, item.author_id, item.author_name, item.posted_at, item.text];
        const inserted = await client.query(
          "INSERT INTO work_queue_items(project,sequence,message_id,author_id,author_name,posted_at,text,status) " +
          "VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (project,message_id) DO NOTHING", [...args, status],
        );
        if (!inserted.rowCount) {
          const match = await client.query(
            "SELECT 1 FROM work_queue_items WHERE project=$1 AND sequence=$2 AND message_id=$3 AND author_id=$4 " +
            "AND author_name=$5 AND posted_at=$6 AND text=$7", args,
          );
          if (!match.rowCount) throw new Error("Conflicting saved " + project + " request at sequence " + item.sequence);
        }
      }
      for (const [commit, notice] of Object.entries(state.notices)) {
        if (project !== "farfield" || !sha.test(commit) || !["pending","sent"].includes(notice?.status) ||
            (notice.status === "sent" && !id.test(notice.message_id || ""))) throw new Error("Invalid saved release receipt");
        const result = await client.query(
          "INSERT INTO work_queue_release_notices(project,commit_sha,status,message_id) VALUES($1,$2,$3,$4) " +
          "ON CONFLICT (project,commit_sha) DO NOTHING",
          [project,commit,notice.status,notice.status === "sent" ? notice.message_id : null],
        );
        if (!result.rowCount) {
          const match = await client.query("SELECT status,message_id FROM work_queue_release_notices WHERE project=$1 AND commit_sha=$2", [project,commit]);
          if (notice.status === "sent" && (match.rows[0]?.status !== "sent" || match.rows[0]?.message_id !== notice.message_id)) {
            throw new Error("Conflicting saved release receipt");
          }
        }
      }
      await client.query("UPDATE work_queue_projects SET last_sequence=greatest(last_sequence,$2) WHERE project=$1",
        [project, state.items.length]);
      counts[project] = { proposals: state.items.length, notices: Object.keys(state.notices).length };
    }
    await client.query("COMMIT");
    return counts;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function main() {
  const envFile = process.argv[2];
  if (!envFile) throw new Error("Pass a private bot dotenv file");
  const env = { ...dotenv.parse(fs.readFileSync(envFile)), ...process.env };
  if (!env.WORK_QUEUE_DATABASE_URL) throw new Error("Missing WORK_QUEUE_DATABASE_URL");
  const overrides = process.argv[3] ? JSON.parse(fs.readFileSync(process.argv[3],"utf8")) : [];
  if (!Array.isArray(overrides) || overrides.some(row => !WORK_STATUSES.has(row.status))) throw new Error("Invalid migration status overrides");
  const pool = new Pool({ connectionString: env.WORK_QUEUE_DATABASE_URL, connectionTimeoutMillis: 5000 });
  try { console.log(JSON.stringify(await importQueues(pool, env, overrides))); }
  finally { await pool.end(); }
}
if (require.main === module) main().catch(error => {
  console.error(error.code ? "Queue migration failed: " + error.code : error.message);
  process.exitCode = 1;
});
module.exports = { importQueues };
