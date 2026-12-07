const assert = require("node:assert/strict");
const { once } = require("node:events");
const { test } = require("node:test");
const { startFeedbackBridge } = require("../src/feedbackBridge");

test("asset thread pages are scoped, authenticated, and preserve original attachment URLs", async (t) => {
  const calls = [];
  const attachment = {
    id: "501", name: "golem.png", url: "https://cdn.discordapp.com/attachments/303/501/golem.png?hm=fixture",
    size: 2096, contentType: "image/png",
  };
  const message = (id) => ({
    id, guildId: "101", channelId: "303", createdTimestamp: 0, author: { username: "artist" },
    content: "Updated animation", attachments: new Map([[attachment.id, attachment]]),
  });
  let threadParent = "202";
  let canRead = true;
  const thread = {
    id: "303", guildId: "101", get parentId() { return threadParent; }, type: 11, archived: true,
    permissionsFor: () => ({ has: () => canRead }),
    messages: {
      async fetch(options) {
        calls.push(options);
        const ids = options.before
          ? ["89"]
          : Array.from({ length: 20 }, (_, index) => String(90 + index));
        return new Map(ids.map((id) => [id, message(id)]));
      },
    },
  };
  const client = {
    channels: {
      async fetch(id) {
        calls.push(id);
        return id === "303" ? thread : { id, guildId: "101", type: 15 };
      },
    },
  };
  const token = "fixture-".repeat(5);
  const bridge = startFeedbackBridge(client, {}, {
    feedbackIngestToken: token,
    assetThreadScope: "101:202:303",
  }, console, 0);
  await once(bridge, "listening");
  t.after(() => { bridge.closeAllConnections(); bridge.close(); });
  const origin = "http://127.0.0.1:" + bridge.address().port;
  const read = (path, method = "GET") => fetch(origin + path, {
    method, headers: { Authorization: "Bearer " + token },
  });

  assert.equal((await fetch(origin + "/asset-threads/303/messages")).status, 401);
  assert.equal((await read("/asset-threads/404/messages")).status, 404);
  assert.equal((await read("/asset-threads/303/messages", "POST")).status, 404);
  assert.equal((await read("/asset-threads/303/messages?before=invalid")).status, 400);
  assert.deepEqual(calls, []);

  const first = await read("/asset-threads/303/messages");
  assert.equal(first.status, 200);
  const page = await first.json();
  assert.equal(page.thread_id, "303");
  assert.equal(page.untrusted_content, true);
  assert.equal(page.messages.length, 20);
  assert.equal(page.messages[0].id, "109");
  assert.equal(page.messages[0].attachments[0].url, attachment.url);
  assert.equal(page.next_before, "90");
  assert.deepEqual(calls[2], { limit: 20, cache: false });

  const last = await read("/asset-threads/303/messages?before=" + page.next_before);
  assert.equal(last.status, 200);
  const older = await last.json();
  assert.deepEqual(older.messages.map((entry) => entry.id), ["89"]);
  assert.equal(older.next_before, null);
  assert.deepEqual(calls[5], { limit: 20, cache: false, before: "90" });

  canRead = false;
  assert.equal((await read("/asset-threads/303/messages")).status, 502);
  canRead = true;
  threadParent = "999";
  assert.equal((await read("/asset-threads/303/messages")).status, 404);
  assert.equal(calls.filter((call) => typeof call === "object").length, 2);
});
