const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createFarfieldQueue, registerFarfieldCapture } = require("../src/farfieldQueue");

const guild = "111111111111111111", channel = "222222222222222222", bot = "333333333333333333";
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "farfield-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const config = { discordReadGuildId: guild, farfieldChannelId: channel, farfieldQueueFile: path.join(dir, "state.json") };
  const message = (id, extra = {}) => ({
    id, guildId: guild, channelId: channel, mentions: { users: new Set([bot]) },
    author: { id: "444444444444444444", username: "test-designer" },
    content: `<@${bot}> Lower the ledge`, createdTimestamp: Date.now(), ...extra,
  });
  return { config, message, queue: createFarfieldQueue(config) };
}

test("captures each explicit channel mention once; queues in arrival order across restarts", t => {
  const { config, queue, message } = setup(t);
  const first = "555555555555555555", second = "555555555555555554";
  assert.equal(queue.capture(message(first, { channelId: "777777777777777777" }), bot), false);
  assert.equal(queue.capture(message(first, { guildId: "777777777777777777" }), bot), false);
  assert.equal(queue.capture(message(first, { content: "Only a reply notification" }), bot), false);
  assert.equal(queue.capture(message(first, { mentions: { users: new Set() } }), bot), false);
  assert.equal(queue.capture(message(first, { webhookId: "555555555555555558" }), bot), false);
  assert.equal(queue.capture(message(first, { author: { bot: true } }), bot), false);
  assert.equal(queue.capture(message(first), bot), true);
  assert.equal(queue.capture(message(first), bot), false);
  assert.equal(queue.capture(message(second), bot), true);
  const page = queue.list(0, 1);
  assert.equal(page.has_more, true);
  assert.equal(page.items[0].text, "Lower the ledge");
  assert.equal(page.items[0].message_id, first);
  assert.equal(page.untrusted_content, true);
  const restarted = createFarfieldQueue(config);
  assert.equal(restarted.capture(message(first), bot), false);
  const next = restarted.list(page.next_cursor, 1);
  assert.deepEqual(next.items.map(x => x.message_id), [second]);
  assert.equal(next.has_more, false);
  assert.deepEqual(restarted.list(next.next_cursor, 1).items, []);
  assert.equal(restarted.list(9, 1), null);
});

test("completion notice is scoped, has no mentions, cannot duplicate and survives restart", async t => {
  const { config, queue } = setup(t);
  const calls = [];
  const client = { user: { id: bot }, channels: { fetch: async id => {
    assert.equal(id, channel);
    return { id: channel, guildId: guild, type: 0, permissionsFor: () => ({ has: () => true }),
      send: async msg => { calls.push(msg); return { id: "666666666666666666" }; } };
  } } };
  const sha = "a".repeat(40);
  const results = await Promise.all([queue.publish(client, sha, "Updated the ledge. @everyone"),
    queue.publish(client, sha, "duplicate")]);
  assert.equal(results.filter(x => x.status === "sent" && !x.duplicate).length, 1);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].allowedMentions.parse, []);
  assert.match(calls[0].content, /github.com\/csclyde\/Farfield\/commit/);
  assert.equal((await createFarfieldQueue(config).publish(client, sha, "duplicate")).duplicate, true);
  assert.equal(calls.length, 1);

  const failureClient = { user: client.user, channels: { fetch: async () => ({
    id: channel, guildId: guild, type: 0, permissionsFor: () => ({ has: () => true }),
    send: async () => { throw new Error("ambiguous send"); },
  }) } };
  const other = "b".repeat(40);
  const restarted = createFarfieldQueue(config);
  await assert.rejects(restarted.publish(failureClient, other, "test"));
  assert.equal((await createFarfieldQueue(config).publish(client, other, "retry")).status, "uncertain");
  assert.equal(calls.length, 1);
});
test("reacts only after a new proposal is durable; rejected reactions preserve it", async t => {
  const { config, queue, message } = setup(t);
  let event;
  const logs = [], reactions = [];
  const logger = { error: value => logs.push(value), warn: value => logs.push(value) };
  const client = { user: { id: bot }, on: (name, handler) => {
    assert.equal(name, "messageCreate");
    event = handler;
  } };
  registerFarfieldCapture(client, queue, logger);
  const first = "555555555555555555", second = "555555555555555554";
  const react = async emoji => {
    assert.equal(createFarfieldQueue(config).list(0, 1).items[0].message_id, first);
    reactions.push(emoji);
  };
  await event(message(first, { channelId: "777777777777777777", react }));
  await event(message(first, { react }));
  await event(message(first, { react }));
  assert.deepEqual(reactions, ["\u2705"]);
  await event(message(second, { react: async () => { throw new Error("missing permissions"); } }));
  assert.equal(logs.length, 1);
  assert.equal(createFarfieldQueue(config).list(1, 1).items[0].message_id, second);

  registerFarfieldCapture(client, { capture() { throw new Error("no storage"); } }, logger);
  await event(message("555555555555555553", { react }));
  assert.equal(logs.length, 2);
  assert.deepEqual(reactions, ["\u2705"]);
});
