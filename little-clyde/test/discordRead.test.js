const assert = require("node:assert/strict");
const { once } = require("node:events");
const { test } = require("node:test");
const { ChannelType } = require("discord.js");
const { startFeedbackBridge } = require("../src/feedbackBridge");

test("authenticated live reads discover channels and page through guild history and private archives", async () => {
  const token = "fixture-".repeat(5);
  const reads = [];
  const archiveTime = new Date("2026-12-07T00:00:00Z");
  const filename = "art.zip";
  const attachment = {
    id: "6", name: filename, url: "https://cdn.discordapp.com/attachments/3/6/art.zip?hm=fixture",
    size: 80, contentType: "application/zip",
  };
  let canRead = true;
  let canManage = true;
  const permissions = () => ({has: flag => flag === "ManageThreads" ? canManage : canRead});
  const channel = (id, type, guildId) => ({
    id, type, guildId, name: "channel " + id, permissionsFor: permissions, isThread: () => type === ChannelType.PrivateThread,
  });
  const textRoom = channel("2", ChannelType.GuildText, "1");
  const otherServer = channel("4", ChannelType.GuildText, "10");
  const privateThread = {...channel("3", ChannelType.PrivateThread, "1"), parentId: "2", archived: true, archivedAt: archiveTime};
  const message = id => ({
    id, channelId: "3", guildId: "1", createdTimestamp: 0,
    content: "Original message", attachments: new Map([["6", attachment]]),
    messageSnapshots: new Map([["505", {content: "Forwarded", attachments: new Map([["6", attachment]])}]]),
  });
  privateThread.messages = {async fetch(options) {
    reads.push(options);
    if (options.message) return message(options.message);
    const ids = options.before ? ["10"] : Array.from({length: 20}, (_, i) => String(11 + i));
    return new Map(ids.map(id => [id, message(id)]));
  }};
  textRoom.threads = {
    async fetchActive() { return {threads: new Map()}; },
    async fetchArchived(options) {
      reads.push(options);
      return options.before
        ? {threads: new Map(), hasMore: false}
        : {threads: new Map([["3", privateThread]]), hasMore: true};
    },
  };
  otherServer.messages = {fetch: () => assert.fail("cross-server history was fetched")};
  const client = {
    guilds: {fetch: async id => ({id, channels: {fetch: async () => new Map([["2", textRoom], ["4", otherServer]])}})},
    channels: {fetch: async id => new Map([["2", textRoom], ["3", privateThread], ["4", otherServer]]).get(id)},
  };
  const config = {feedbackIngestToken: token, discordReadGuildId: "1"};
  const bridge = startFeedbackBridge(client, {}, config, console, 0);
  await once(bridge, "listening");
  try {
    const origin = "http://127.0.0.1:" + bridge.address().port + "/discord-read/channels";
    const get = async (suffix, method = "GET") => fetch(origin + suffix, {
      method, headers: {Authorization: "Bearer " + token},
    });

    assert.equal((await fetch(origin)).status, 401);
    assert.equal((await get("/4/messages")).status, 404);
    assert.equal((await get("/3/messages", "POST")).status, 404);
    assert.deepEqual((await (await get("")).json()).channels.map(c => [c.id, c.all_private_threads]), [["2", true]]);

    const archive = await (await get("/2/threads?state=private_archived")).json();
    assert.equal(archive.next_before, archiveTime.toISOString());
    assert.equal(archive.threads[0].id, "3");
    assert.equal(reads.at(-1).fetchAll, true);
    const previous = await (await get("/2/threads?state=private_archived&before=" + encodeURIComponent(archive.next_before))).json();
    assert.deepEqual(previous.threads, []);
    assert.equal(previous.next_before, null);
    const joined = await (await get("/2/threads?state=joined_private_archived")).json();
    assert.equal(joined.next_before, "3");
    assert.equal(reads.at(-1).fetchAll, false);
    assert.equal((await get("/2/threads?state=active&before=3")).status, 400);
    canManage = false;
    assert.equal((await get("/2/threads?state=private_archived")).status, 403);

    const page = await (await get("/3/messages")).json();
    assert.equal(page.messages.length, 20);
    assert.equal(page.messages[0].id, "30");
    assert.equal(page.next_before, "11");
    assert.equal(page.untrusted_content, true);
    const older = await (await get("/3/messages?before=" + page.next_before)).json();
    assert.equal(older.messages[0].id, "10");
    assert.equal(older.next_before, null);
    const {message: original} = await (await get("/3/messages/30")).json();
    assert.equal(original.attachments[0].url, attachment.url);
    assert.equal(original.forwarded_messages[0].attachments[0].name, filename);
    assert.deepEqual(reads.at(-1), {message: "30", force: true, cache: false});
    assert.equal((await get("/3/messages?before=no")).status, 400);

    canRead = false;
    assert.equal((await get("/3/messages")).status, 403);
    config.discordReadGuildId = "";
    assert.equal((await get("")).status, 503);
  } finally {
    bridge.closeAllConnections();
    bridge.close();
  }
});
