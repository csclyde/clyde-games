"use strict";
const { SUPPORTED_GUILD } = require("./manualRouting");

const threadTypes = [10, 11, 12];
const parentTypes = [0, 5, 15, 16];
const messageTypes = [0, 2, 5, 10, 11, 12, 13];
const id = value => typeof value === "string" && /^[1-9]\d{0,19}$/.test(value) && BigInt(value) < (1n << 64n);
const epoch = 1420070400000;
const channelLink = channel => "https://discord.com/channels/" + SUPPORTED_GUILD + "/" + channel.id;
const iso = value => Number.isFinite(value) ? new Date(value).toISOString() : null;
const allows = (channel, user, ...permissions) => !!channel.permissionsFor(user)?.has(permissions);
const order = (a, b) => a.id === b.id ? 0 : BigInt(a.id) > BigInt(b.id) ? -1 : 1;

class RequestError extends Error {}
function check(ok, message) { if (!ok) throw new RequestError(message); }
function bounded(value, fallback, max) {
  if (value === undefined) return fallback;
  check(Number.isInteger(value) && value >= 1 && value <= max, "limit must be between 1 and " + max);
  return value;
}
function date(value) {
  check(typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(value), "Use an RFC 3339 timestamp with a timezone");
  const ms = Date.parse(value);
  check(Number.isFinite(ms) && ms >= epoch && ms < epoch + 2 ** 42 - 1, "Timestamp out of Discord range");
  return ms;
}
const lowerSnowflake = ms => (BigInt(ms - epoch) << 22n).toString();
function describe(c, user) {
  const thread = threadTypes.includes(c.type);
  return { id: c.id, name: c.name, type: c.type, parent_id: c.parentId || null, url: channelLink(c),
    can_read_history: typeof c.messages?.fetch === "function" && allows(c, user, "ReadMessageHistory"),
    can_send: typeof c.send === "function" && !c.archived && !c.locked && allows(c, user, thread ? "SendMessagesInThreads" : "SendMessages"),
    ...(thread ? { archived: !!c.archived, locked: !!c.locked, created_at: iso(c.createdTimestamp), archived_at: iso(c.archiveTimestamp), last_message_id: c.lastMessageId || null, applied_tags: c.appliedTags || [] } : {}) };
}
function message(m, c) {
  check(id(m.id) && m.guildId === SUPPORTED_GUILD && m.channelId === c.id, "Discord message scope mismatch");
  return { id: m.id, channel_id: c.id, url: channelLink(c) + "/" + m.id, content: m.content || "",
    timestamp: iso(m.createdTimestamp), edited_at: iso(m.editedTimestamp), type: m.type,
    author: { id: m.author?.id, name: m.author?.globalName || m.author?.username, bot: !!m.author?.bot },
    attachments: Array.from(m.attachments?.values() || [], a => ({ id: a.id, name: a.name, url: a.url, size: a.size, content_type: a.contentType })),
    embeds: (m.embeds || []).slice(0, 5).map(e => ({ title: e.title, description: e.description, url: e.url, fields: e.fields?.slice(0, 25) })),
    reactions: Array.from(m.reactions?.cache?.values() || [], r => ({ emoji: r.emoji?.name, id: r.emoji?.id, count: r.count })),
    reference: m.reference ? { message_id: m.reference.messageId, channel_id: m.reference.channelId } : null };
}

function createAdminDiscord(client) {
  const scope = c => c?.guildId === SUPPORTED_GUILD && id(c.id);
  const visible = c => scope(c) && allows(c, client.user, "ViewChannel");
  async function channel(cid, types, history = false) {
    check(id(cid), "Exact Discord channel ID required");
    const c = await client.channels.fetch(cid, { force: true });
    check(visible(c) && c.id === cid && types.includes(c.type), "Unsupported or inaccessible Discord channel in the configured server");
    if (threadTypes.includes(c.type)) {
      await channel(c.parentId, parentTypes, history);
      if (c.type === 12 && !allows(c, client.user, "ManageThreads")) {
        const member = await client.rest.get("/channels/" + c.id + "/thread-members/" + client.user.id);
        check(member?.user_id === client.user.id && member.id === c.id, "Little Clyde is not a member of this private thread");
      }
    }
    check(!history || allows(c, client.user, "ReadMessageHistory"), "Discord history permission unavailable");
    return c;
  }
  return async (action, args) => {
    check(client.isReady(), "Little Clyde is not connected to Discord");
    check(args && typeof args === "object" && !Array.isArray(args), "Expected a JSON object");
    if (action === "channels") {
      const guild = await client.guilds.fetch(SUPPORTED_GUILD);
      check(guild?.id === SUPPORTED_GUILD, "Configured guild unavailable");
      const channels = await guild.channels.fetch();
      return { guild_id: guild.id, channels: [...channels.values()].filter(visible).map(c => describe(c, client.user)) };
    }
    if (action === "threads") {
      const p = await channel(args.channel_id, parentTypes, true);
      const mode = args.mode || "active";
      check(["active", "archived", "archived_private"].includes(mode), "Unknown thread listing mode");
      check(mode !== "archived_private" || p.type === 0, "Private threads only exist in text channels");
      if (mode === "active") {
        check(args.before === undefined && args.limit === undefined, "Active threads return the full visible list without a cursor or limit");
        const active = await p.threads.fetchActive(false);
        const items = [];
        for (const t of active.threads.values()) {
          if (t.parentId !== p.id || !visible(t) || !threadTypes.includes(t.type)) continue;
          // Discord's active-thread response is scoped to threads the bot may see.
          items.push(describe(t, client.user));
        }
        return { channel: describe(p, client.user), mode, threads: items.sort(order), complete: true };
      }
      const ownPrivate = mode === "archived_private" && !allows(p, client.user, "ManageThreads");
      const limit = bounded(args.limit, 25, 100);
      const before = args.before === undefined ? undefined : ownPrivate ? args.before : new Date(date(args.before));
      check(!ownPrivate || before === undefined || id(before), "Joined private archive cursor must be a thread ID");
      const result = await p.threads.fetchArchived({ type: mode === "archived" ? "public" : "private", fetchAll: !ownPrivate, limit, before }, false);
      const all = [...result.threads.values()];
      const archives = all.filter(t => t.parentId === p.id && visible(t) && t.type === (mode === "archived_private" ? 12 : p.type === 5 ? 10 : 11));
      const cursor = ownPrivate ? all.sort(order).at(-1)?.id : iso(Math.min(...all.map(t => t.archiveTimestamp ?? Infinity)));
      check(!result.hasMore || (cursor && (ownPrivate ? cursor !== args.before : before === undefined || Date.parse(cursor) < before.getTime())), "Discord archive pagination stalled");
      return { channel: describe(p, client.user), mode, threads: archives.map(t => describe(t, client.user)), next_before: result.hasMore ? cursor : null, complete: !result.hasMore, ...(mode === "archived_private" ? {joined_only:ownPrivate} : {}) };
    }
    if (action === "get") {
      const parts = typeof args.url === "string" && /^https:\/\/(?:ptb\.|canary\.)?discord\.com\/channels\/(\d{1,20})\/(\d{1,20})\/(\d{1,20})\/?$/.exec(args.url);
      check(parts && parts[1] === SUPPORTED_GUILD && id(parts[3]), "Use an exact message link from the configured Discord server");
      const c = await channel(parts[2], messageTypes, true);
      const m = await c.messages.fetch({ message: parts[3], force: true, cache: false });
      check(m?.id === parts[3], "Discord message identity mismatch");
      return { channel: describe(c, client.user), message: message(m, c) };
    }
    if (action === "history") {
      const c = await channel(args.channel_id, messageTypes, true);
      const limit = bounded(args.limit, 25, 50);
      const from = args.since === undefined ? undefined : date(args.since);
      const to = args.until === undefined ? undefined : date(args.until);
      check(from === undefined || to === undefined || from < to, "since must precede until");
      check(args.before === undefined || id(args.before), "Invalid message cursor");
      let before = args.before ?? (to === undefined ? undefined : lowerSnowflake(to));
      if (before && to !== undefined && BigInt(before) > BigInt(lowerSnowflake(to))) before = lowerSnowflake(to);
      const fetched = await c.messages.fetch({ limit: limit + 1, ...(before ? { before } : {}), cache: false });
      const sorted = Array.from(fetched.values()).sort(order);
      const selected = sorted.filter(m => (from === undefined || m.createdTimestamp >= from) && (to === undefined || m.createdTimestamp < to));
      const items = selected.slice(0, limit);
      return { channel: describe(c, client.user), messages: items.map(m => message(m, c)), next_before: selected.length > limit ? items.at(-1).id : null, complete: selected.length <= limit };
    }
    if (action === "send") {
      const c = await channel(args.channel_id, messageTypes, true);
      check(describe(c, client.user).can_send, "Little Clyde cannot send here; archived or locked threads are never reopened");
      check(typeof args.text === "string" && args.text.trim() && args.text.length <= 2000, "Message must contain 1–2000 UTF-16 characters");
      check(typeof args.request_id === "string" && /^[A-Za-z0-9_-]{16,25}$/.test(args.request_id), "Use a unique 16–25 character request ID and reuse it only for the exact send");
      const sent = await c.send({ content: args.text, allowedMentions: { parse: [], repliedUser: false }, nonce: args.request_id, enforceNonce: true });
      check(sent?.content === args.text && sent?.author?.id === client.user.id, "Discord send result differs from the requested message; do not retry blindly");
      return { channel: describe(c, client.user), message: message(sent, c) };
    }
    throw new RequestError("Unknown Discord operation");
  };
}
async function readAdminBody(req) {
  check(req.headers["content-type"] === "application/json", "Expected application/json");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    check(size <= 16384, "Discord request exceeds limit");
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new RequestError("Invalid Discord request JSON"); }
}
module.exports = { createAdminDiscord, readAdminBody, RequestError };
