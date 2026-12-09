const fs = require("node:fs");
const path = require("node:path");
const { makePostgresQueue } = require("./postgresWorkQueue");

const snowflake = /^[1-9]\d{16,21}$/;

function createFarfieldQueue(config, logger = console) {
  return createWorkQueue({
    channel: config.farfieldChannelId, guild: config.discordReadGuildId, file: config.farfieldQueueFile,
    project: "farfield", pool: config.workQueueDb,
    label: "Farfield", releaseCommitBase: "https://github.com/csclyde/Farfield/commit/",
  }, logger);
}

function createHeptagramQueue(config, logger = console) {
  const channel = config.heptagramChannelId;
  const file = config.heptagramQueueFile;
  if (!channel || (!config.workQueueDb && !file)) return null;
  if (channel === config.farfieldChannelId ||
      (!config.workQueueDb && config.farfieldQueueFile && path.resolve(file) === path.resolve(config.farfieldQueueFile))) {
    logger.error("Heptagram queue unavailable: Farfield and Heptagram must use separate channels and state files");
    return null;
  }
  return createWorkQueue({ channel, guild: config.discordReadGuildId, file, label: "Heptagram",
    project: "heptagram", pool: config.workQueueDb }, logger);
}

function createWorkQueue(scope, logger) {
  const { channel, guild, file, label, releaseCommitBase, pool } = scope;
  if (!snowflake.test(channel || "") || !snowflake.test(guild || "")) return null;
  if (pool) return makePostgresQueue(pool, { ...scope, proposalFromMessage });
  if (!path.isAbsolute(file || "")) return null;

  let state = { items: [], notices: {} };
  try {
    state = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!Array.isArray(state.items) || !state.notices || state.items.some((item, i) => item.sequence !== i + 1 || item.channel_id !== channel || item.guild_id !== guild)) throw new Error("invalid queue");
  } catch (error) {
    if (error.code !== "ENOENT") {
      logger.error(label + " queue unavailable: could not read state");
      return null;
    }
  }
  function save(next) {
    const temporary = file + ".tmp";
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(temporary, JSON.stringify(next), { mode: 0o600, flush: true });
    fs.renameSync(temporary, file);
    state = next;
  }

  function capture(message, botId) {
    const item = proposalFromMessage(message, botId, guild, channel);
    if (!item || state.items.some(existing => existing.message_id === item.message_id)) return false;
    if (state.items.length >= 10000) throw new Error(label + " proposal storage limit reached");
    save({ ...state, items: [...state.items, { ...item, sequence: state.items.length + 1 }] });
    return true;
  }

  function list(after, limit) {
    if (after > state.items.length) return null;
    const items = state.items.slice(after, after + limit);
    return { items, next_cursor: items.at(-1)?.sequence ?? after,
      has_more: after + items.length < state.items.length, untrusted_content: true };
  }

  async function publish(client, commit, summary) {
    const key = commit.toLowerCase();
    const receipt = Object.hasOwn(state.notices, key) ? state.notices[key] : null;
    if (receipt) return receipt.status === "sent" ? { ...receipt, duplicate: true } : { status: "uncertain" };
    const destination = await client.channels.fetch(channel);
    if (destination?.id !== channel || destination?.guildId !== guild || destination?.type !== 0 ||
        !destination.permissionsFor?.(client.user)?.has(["ViewChannel", "SendMessages"])) return { status: "unavailable" };
    // The permission lookup awaits. Re-check before claiming the commit.
    if (Object.hasOwn(state.notices, key)) {
      const existing = state.notices[key];
      return existing.status === "sent" ? { ...existing, duplicate: true } : { status: "uncertain" };
    }
    const content = `${label} update ready to pull\n\n${summary}\n\nCommit: ${releaseCommitBase}${key}`;
    if (content.length > 2000) return { status: "invalid" };
    save({ ...state, notices: { ...state.notices, [key]: { status: "pending" } } });
    // A Discord error can be ambiguous. Never auto-retry a potentially accepted message.
    const result = await destination.send({ content, allowedMentions: { parse: [], repliedUser: false }, flags: 4 });
    const sent = { status: "sent", message_id: result.id, url: `https://discord.com/channels/${guild}/${channel}/${result.id}` };
    save({ ...state, notices: { ...state.notices, [key]: sent } });
    return sent;
  }
  return releaseCommitBase ? { capture, list, publish } : { capture, list };
}

function proposalFromMessage(message, botId, guild, channel) {
  if (!botId || message.guildId !== guild || message.channelId !== channel ||
      !message.author || message.author.bot || message.webhookId ||
      !snowflake.test(message.id || "") || !message.mentions?.users?.has(botId)) return null;
  // A reply's notify-user flag is not a literal direct mention.
  const content = String(message.content || "");
  const mention = new RegExp("<@!?" + botId + ">", "g");
  const text = content.replace(mention, "").trim();
  if (!new RegExp("<@!?" + botId + ">").test(content) || !text) return null;
  return {
    guild_id: guild, channel_id: channel, message_id: message.id,
    author_id: message.author.id, author_name: message.author.username,
    posted_at: new Date(message.createdTimestamp).toISOString(), text: text.slice(0, 4000),
    url: "https://discord.com/channels/" + guild + "/" + channel + "/" + message.id,
  };
}

function registerFarfieldCapture(client, queue, logger = console) {
  registerWorkCapture(client, queue, "Farfield", logger);
}

function registerHeptagramCapture(client, queue, logger = console) {
  registerWorkCapture(client, queue, "Heptagram", logger);
}

function registerWorkCapture(client, queue, label, logger) {
  if (!queue) return;
  client.on("messageCreate", async message => {
    try {
      if (!await queue.capture(message, client.user?.id)) return;
    } catch {
      logger.error("Could not persist a " + label + " proposal");
      return;
    }
    try {
      await message.react("\u2705");
    } catch {
      logger.warn(label + " proposal saved but Discord rejected its confirmation reaction");
    }
  });
}

module.exports = { createFarfieldQueue, registerFarfieldCapture, createHeptagramQueue, registerHeptagramCapture };
