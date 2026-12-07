const { threadScope } = require("./forumFeedback");

const pageSize = 20;

async function readAssetThreadPage(client, scope, threadId, before) {
  if (!/^\d{1,22}:\d{1,22}:\d{1,22}$/.test(scope || "")) return null;
  const [guildId, forumId, allowedThreadId] = scope.split(":");
  if (threadId !== allowedThreadId) return null;

  const [thread, forum] = await Promise.all([
    client.channels.fetch(threadId, { force: true }),
    client.channels.fetch(forumId, { force: true }),
  ]);
  if (thread?.id !== threadId || !threadScope(thread, { guildId, id: forumId }) ||
      forum?.id !== forumId || forum.guildId !== guildId || forum.type !== 15) {
    return null;
  }
  if (!thread.permissionsFor(client.user)?.has(["ViewChannel", "ReadMessageHistory"])) {
    throw new Error("Discord asset thread history permission unavailable");
  }

  const fetched = await thread.messages.fetch({
    limit: pageSize,
    cache: false,
    ...(before ? { before } : {}),
  });
  const ordered = [...fetched.values()].sort((a, b) => BigInt(a.id) > BigInt(b.id) ? -1 : 1);
  const messages = ordered.map((message) => {
    if (message.channelId !== threadId || message.guildId !== guildId ||
        (before && BigInt(message.id) >= BigInt(before))) {
      throw new Error("Discord asset message scope or cursor mismatch");
    }
    return {
      id: message.id,
      timestamp: new Date(message.createdTimestamp).toISOString(),
      author: message.author?.username,
      content: message.content || "",
      url: message.url,
      attachments: [...message.attachments.values()].map((attachment) => ({
        id: attachment.id,
        name: attachment.name,
        url: attachment.url,
        size: attachment.size,
        content_type: attachment.contentType,
      })),
    };
  });

  return {
    thread_id: threadId,
    messages,
    next_before: messages.length === pageSize ? messages.at(-1).id : null,
    untrusted_content: true,
  };
}

module.exports = { readAssetThreadPage };
