const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter, once } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  createFarfieldQueue, registerFarfieldCapture, createHeptagramQueue, registerHeptagramCapture,
} = require("../src/farfieldQueue");
const { startFeedbackBridge } = require("../src/feedbackBridge");

const guild = "111111111111111111", farfield = "222222222222222222";
const heptagram = "222222222222222223", bot = "333333333333333333";

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "heptagram-queue-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return {
    discordReadGuildId: guild,
    farfieldChannelId: farfield, heptagramChannelId: heptagram,
    farfieldQueueFile: path.join(dir, "farfield.json"),
    heptagramQueueFile: path.join(dir, "heptagram.json"),
    feedbackIngestToken: "q".repeat(40),
  };
}

test("each channel has its own durable queue, cursor, and successful capture reactions", async t => {
  const config = fixture(t);
  const farfieldQueue = createFarfieldQueue(config), heptagramQueue = createHeptagramQueue(config);
  assert.equal(heptagramQueue.publish, undefined);
  const client = new EventEmitter();
  client.user = { id: bot };
  registerFarfieldCapture(client, farfieldQueue);
  registerHeptagramCapture(client, heptagramQueue);
  const reacted = [];
  const farfieldID = "555555555555555555", heptaID1 = "555555555555555556", heptaID2 = "555555555555555557";
  function msg(id, channelId, authorId) {
    return {
      id, channelId, guildId: guild, author: { id: authorId, username: "teammate" },
      content: "<@" + bot + "> Proposal", createdTimestamp: Date.now(),
      mentions: { users: new Set([bot]) },
      async react(emoji) {
        const reopen = channelId === heptagram ? createHeptagramQueue(config) : createFarfieldQueue(config);
        assert.ok(reopen.list(0, 20).items.some(item => item.message_id === id));
        reacted.push([id, emoji]);
      },
    };
  }
  const emit = async message => {
    for (const handler of client.listeners("messageCreate")) await handler(message);
  };
  await emit(msg(farfieldID, farfield, "444444444444444444"));
  const first = msg(heptaID1, heptagram, "444444444444444445");
  await emit(first);
  await emit(first);
  await emit(msg(heptaID2, heptagram, "444444444444444446"));
  const unrelated = msg("555555555555555558", "222222222222222224", "444444444444444446");
  await emit(unrelated);
  await emit({ ...unrelated, channelId: heptagram, content: "Only a notification" });
  await emit({ ...unrelated, channelId: heptagram, author: { bot: true } });
  await emit({ ...unrelated, channelId: heptagram, webhookId: "123" });
  assert.deepEqual(reacted, [[farfieldID, "✅"], [heptaID1, "✅"], [heptaID2, "✅"]]);

  const server = startFeedbackBridge(client, {}, config, console, 0, farfieldQueue, heptagramQueue);
  t.after(() => {server.closeAllConnections?.(); server.close();});
  await once(server, "listening");
  const request = (route, options = {}) => fetch("http://127.0.0.1:" + server.address().port + route, {
    headers: {Authorization: "Bearer " + config.feedbackIngestToken}, ...options,
  });
  assert.equal((await request("/heptagram/queue", {headers: {}})).status, 401);
  assert.equal((await request("/heptagram/queue?limit=100")).status, 400);
  assert.equal((await request("/heptagram/queue", {method: "POST"})).status, 405);
  assert.equal((await request("/heptagram/notice", {method: "POST"})).status, 404);
  const far = await (await request("/farfield/queue")).json();
  const h1 = await (await request("/heptagram/queue?limit=1")).json();
  const h2 = await (await request("/heptagram/queue?after=" + h1.next_cursor)).json();
  assert.deepEqual(far.items.map(item => item.message_id), [farfieldID]);
  assert.deepEqual(h1.items.map(item => item.message_id), [heptaID1]);
  assert.deepEqual(h2.items.map(item => item.message_id), [heptaID2]);
  assert.deepEqual([far.next_cursor, h1.next_cursor, h2.next_cursor], [1, 1, 2]);
  assert.deepEqual([far.has_more, h1.has_more, h2.has_more], [false, true, false]);
  assert.equal(h1.untrusted_content, true);
  assert.deepEqual((await (await request("/farfield/queue")).json()), far);
  assert.equal(createHeptagramQueue(config).capture(first, bot), false);
});

test("missing or overlapping Heptagram settings leave Farfield usable", t => {
  const config = fixture(t);
  const errors = [];
  const logger = {error: text => errors.push(text)};
  assert.equal(createHeptagramQueue({...config, heptagramChannelId: ""}, logger), null);
  assert.equal(createHeptagramQueue({...config, heptagramChannelId: farfield}, logger), null);
  assert.equal(createHeptagramQueue({...config, heptagramQueueFile: config.farfieldQueueFile}, logger), null);
  assert.equal(errors.length, 2);
  assert.deepEqual(createFarfieldQueue(config).list(0, 20).items, []);
});
