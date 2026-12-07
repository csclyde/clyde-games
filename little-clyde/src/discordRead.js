const { ChannelType } = require("discord.js");

const messageTypes = new Set([
  ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice,
  ChannelType.GuildStageVoice, ChannelType.AnnouncementThread, ChannelType.PublicThread, ChannelType.PrivateThread,
]);
const threadParents = new Set([
  ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildMedia,
]);
const historyPermissions = ["ViewChannel", "ReadMessageHistory"];
const snowflake = /^\d{1,22}$/;
const isoDate = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;
const pageSize = 20;

class DiscordReadError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function channelSummary(channel) {
  return {
    id: channel.id, name: channel.name, type: channel.type, parent_id: channel.parentId ?? null,
    ...(channel.isThread() ? {
      archived: channel.archived,
      archive_timestamp: channel.archivedAt?.toISOString() ?? null,
    } : {}),
  };
}

function channelPermissions(client, channel) {
  return channel.permissionsFor(client.user);
}

function attachmentSummaries(attachments) {
  return [...(attachments?.values() ?? [])].map(attachment => ({
    id: attachment.id, name: attachment.name, url: attachment.url, size: attachment.size,
    content_type: attachment.contentType, description: attachment.description,
    width: attachment.width, height: attachment.height,
  }));
}

function messageContent(message) {
  return {
    content: message.content ?? "",
    attachments: attachmentSummaries(message.attachments),
    embeds: message.embeds?.map(embed => embed.toJSON()) ?? [],
    components: message.components?.map(component => component.toJSON()) ?? [],
  };
}

function messageSummary(message, channel) {
  if (message.guildId !== channel.guildId || message.channelId !== channel.id) {
    throw new DiscordReadError(502, "Discord returned a message from a different channel");
  }
  return {
    id: message.id, guild_id: message.guildId, channel_id: message.channelId,
    author: message.author && { id: message.author.id, username: message.author.username, bot: message.author.bot },
    timestamp: new Date(message.createdTimestamp).toISOString(),
    edited_timestamp: message.editedTimestamp ? new Date(message.editedTimestamp).toISOString() : null,
    url: message.url, type: message.type, reference: message.reference,
    ...messageContent(message),
    forwarded_messages: [...(message.messageSnapshots?.values() ?? [])].map(messageContent),
  };
}

async function readChannel(client, guildId, id) {
  const channel = await client.channels.fetch(id, { force: true });
  if (channel?.id !== id || channel.guildId !== guildId) {
    throw new DiscordReadError(404, "Channel is unavailable in the configured Discord server");
  }
  if (!channelPermissions(client, channel)?.has(historyPermissions)) {
    throw new DiscordReadError(403, "Little Clyde lacks View Channel or Read Message History");
  }
  return channel;
}

async function listChannels(client, guildId) {
  const guild = await client.guilds.fetch(guildId);
  if (guild?.id !== guildId) throw new DiscordReadError(404, "Configured Discord server unavailable");
  const fetched = await guild.channels.fetch();
  const channels = [...fetched.values()]
    .filter(channel => channel?.guildId === guildId)
    .map(channel => {
      const permissions = channelPermissions(client, channel);
      const readable = Boolean(permissions?.has(historyPermissions));
      return {
        ...channelSummary(channel), readable,
        message_history: messageTypes.has(channel.type),
        thread_parent: threadParents.has(channel.type),
        all_private_threads: channel.type === ChannelType.GuildText &&
          readable && permissions.has("ManageThreads"),
      };
    });
  return { guild_id: guildId, channels, untrusted_content: true };
}

async function listThreads(client, channel, params) {
  if (!threadParents.has(channel.type) || !channel.threads) {
    throw new DiscordReadError(400, "This channel cannot contain threads");
  }
  const state = params.get("state") ?? "active";
  const before = params.get("before");
  const joined = state === "joined_private_archived";
  const privateArchives = state === "private_archived";
  const active = state === "active";
  if (!active && state !== "public_archived" && !privateArchives && !joined) {
    throw new DiscordReadError(400, "Invalid Discord thread state");
  }
  if (before !== null && (active || !(joined ? snowflake.test(before) : isoDate.test(before) && Number.isFinite(Date.parse(before))))) {
    throw new DiscordReadError(400, "Invalid Discord archive cursor");
  }
  if ((joined || privateArchives) && channel.type !== ChannelType.GuildText) {
    throw new DiscordReadError(400, "Private threads are only supported in text channels");
  }
  if (privateArchives && !channelPermissions(client, channel).has("ManageThreads")) {
    throw new DiscordReadError(403, "Manage Threads is required to list all private archives");
  }

  const fetched = active
    ? await channel.threads.fetchActive(false)
    : await channel.threads.fetchArchived({
      type: joined || privateArchives ? "private" : "public", fetchAll: privateArchives, limit: pageSize,
      ...(before === null ? {} : { before }),
    }, false);
  const threads = [...fetched.threads.values()].map(thread => {
    if (!thread.isThread() || thread.guildId !== channel.guildId || thread.parentId !== channel.id) {
      throw new DiscordReadError(502, "Discord returned a thread from a different channel");
    }
    return channelSummary(thread);
  });
  const last = threads.at(-1);
  const next = fetched.hasMore ? (joined ? last?.id : last?.archive_timestamp) : null;
  if (fetched.hasMore && (!next || next === before)) {
    throw new DiscordReadError(502, "Discord did not advance the archive cursor");
  }
  return { channel_id: channel.id, state, threads, next_before: next, untrusted_content: true };
}

async function listMessages(channel, before) {
  if (before !== null && !snowflake.test(before)) {
    throw new DiscordReadError(400, "Invalid Discord message cursor");
  }
  const fetched = await channel.messages.fetch({
    limit: pageSize, cache: false, ...(before === null ? {} : { before }),
  });
  const ordered = [...fetched.values()].sort((a, b) => BigInt(a.id) > BigInt(b.id) ? -1 : 1);
  if (before && ordered.some(message => BigInt(message.id) >= BigInt(before))) {
    throw new DiscordReadError(502, "Discord did not advance the message cursor");
  }
  const messages = ordered.map(message => messageSummary(message, channel));
  return {
    channel_id: channel.id, messages, next_before: messages.length === pageSize ? messages.at(-1).id : null,
    untrusted_content: true,
  };
}

async function readDiscordPath(client, guildId, url) {
  if (!snowflake.test(guildId ?? "")) throw new DiscordReadError(503, "Server-wide Discord reading is not configured");
  try {
    if (url.pathname === "/discord-read/channels") return await listChannels(client, guildId);
    const route = /^\/discord-read\/channels\/(\d{1,22})\/(threads|messages)(?:\/(\d{1,22}))?$/.exec(url.pathname);
    if (!route || (route[3] && route[2] !== "messages")) throw new DiscordReadError(404, "Unknown Discord read route");
    const channel = await readChannel(client, guildId, route[1]);
    if (route[2] === "threads") return await listThreads(client, channel, url.searchParams);
    if (!messageTypes.has(channel.type) || !channel.messages?.fetch) {
      throw new DiscordReadError(400, "This channel has no message history. For a forum or media channel, list its threads.");
    }
    if (!route[3]) return await listMessages(channel, url.searchParams.get("before"));
    const message = await channel.messages.fetch({ message: route[3], force: true, cache: false });
    if (message?.id !== route[3]) throw new DiscordReadError(502, "Discord returned a different message");
    return { message: messageSummary(message, channel), untrusted_content: true };
  } catch (error) {
    if (error.status === 403 && !(error instanceof DiscordReadError)) {
      throw new DiscordReadError(403, "Discord denied Little Clyde access");
    }
    if (error.status === 404 && !(error instanceof DiscordReadError)) {
      throw new DiscordReadError(404, "Discord channel, thread, or message not found");
    }
    throw error;
  }
}

module.exports = { DiscordReadError, readDiscordPath };
