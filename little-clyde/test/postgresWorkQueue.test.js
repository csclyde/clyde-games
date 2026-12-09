const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter, once } = require("node:events");
const { Pool } = require("pg");
const { createFarfieldQueue, registerFarfieldCapture, createHeptagramQueue, registerHeptagramCapture } = require("../src/farfieldQueue");
const { importQueues } = require("../scripts/import-work-queue");
const { startFeedbackBridge } = require("../src/feedbackBridge");

test("real PostgreSQL migration, independent queues, durable acknowledgements and status changes", {
  skip: !process.env.WORK_QUEUE_TEST_DATABASE_URL,
}, async t => {
  const uri = process.env.WORK_QUEUE_TEST_DATABASE_URL;
  assert.equal(new URL(uri).pathname, "/little_clyde_queue_test");
  const pool = new Pool({ connectionString: uri, connectionTimeoutMillis: 4000 });
  t.after(() => pool.end());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"clyde-pg-test-"));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const guild = "111111111111111111", far = "222222222222222222", hepta = "222222222222222223";
  const bot = "333333333333333333", author = "444444444444444444", legacy = "555555555555555555";
  const commit = "f".repeat(40);
  const legacyFile = path.join(dir,"far.json");
  const soon = "555555555555555556", later = "555555555555555557", farNext = "555555555555555558";
  const fsItem = { sequence:1,guild_id:guild,channel_id:far,message_id:legacy,author_id:author,
    author_name:"test",posted_at:"2026-12-09T06:00:00.000Z",text:"Previously completed",url:"fixture" };
  const legacyBytes = JSON.stringify({items:[fsItem],notices:{[commit]:{status:"sent",message_id:"999999999999999999"}}});
  fs.writeFileSync(legacyFile,legacyBytes);
  const importEnv = { DISCORD_READ_GUILD_ID:guild,DISCORD_FARFIELD_CHANNEL_ID:far,DISCORD_HEPTAGRAM_CHANNEL_ID:hepta,
    FARFIELD_QUEUE_FILE:legacyFile,HEPTAGRAM_QUEUE_FILE:path.join(dir,"missing.json") };
  const overrides = [{project:"farfield",message_id:legacy,sequence:1,status:"complete",commit}];
  const counts = {farfield:{proposals:1,notices:1},heptagram:{proposals:0,notices:0}};
  assert.deepEqual(await importQueues(pool,importEnv,overrides),counts);
  assert.deepEqual(await importQueues(pool,importEnv,overrides),counts);
  assert.equal(fs.readFileSync(legacyFile,"utf8"),legacyBytes);

  const config = { workQueueDb:pool,discordReadGuildId:guild,farfieldChannelId:far,heptagramChannelId:hepta,
    feedbackIngestToken:"t".repeat(40) };
  const fq = createFarfieldQueue(config), hq = createHeptagramQueue(config);
  const original = (await fq.list(0,10)).items[0];
  assert.equal(original.status,"complete");
  assert.equal(original.message_id,legacy);
  assert.equal(original.sequence,1);
  assert.deepEqual((await fq.list(0,10,"new")).items,[]);
  assert.equal((await fq.publish({},commit,"previously sent")).duplicate,true);

  const client = new EventEmitter();
  client.user = {id:bot};
  registerFarfieldCapture(client,fq);
  registerHeptagramCapture(client,hq);
  const reactions = [];
  function message(id,channelId,queue) {
    return {id,channelId,guildId:guild,author:{id:author,username:"test"},createdTimestamp:Date.now(),
      mentions:{users:new Set([bot])},content:"<@"+bot+"> New proposal",
      async react(emoji) {
        assert.ok((await queue.list(0,10)).items.some(x=>x.message_id===id),"not committed at reaction time");
        reactions.push([id,emoji]);
      }};
  }
  const handle = msg => Promise.all(client.listeners("messageCreate").map(handler=>handler(msg)));
  const first = message(soon,hepta,hq);
  await Promise.all([handle(first),handle(first),handle(message(later,hepta,hq)),handle(message(farNext,far,fq))]);
  assert.equal(reactions.length,3);
  assert.ok(reactions.every(x=>x[1]==="✅"));
  const h1 = await hq.list(0,1,"new"), h2 = await hq.list(h1.next_cursor,1,"new");
  assert.equal(h1.has_more,true);
  assert.equal(h2.has_more,false);
  assert.deepEqual(new Set([h1.items[0].message_id,h2.items[0].message_id]),new Set([soon,later]));
  assert.deepEqual((await fq.list(1,10,"new")).items.map(x=>x.message_id),[farNext]);
  assert.equal(await fq.setStatus(soon,"complete"),null);
  await assert.rejects(hq.setStatus(soon,"unknown"));

  const server = startFeedbackBridge(client,{},config,console,0,fq,hq);
  t.after(()=>{server.closeAllConnections?.();server.close();});
  await once(server,"listening");
  const prefix = "http://127.0.0.1:"+server.address().port;
  const headers = {Authorization:"Bearer "+config.feedbackIngestToken,"Content-Type":"application/json"};
  const call = (route,options={})=>fetch(prefix+route,{headers,...options});
  const update = (project,status)=>call("/"+project+"/queue/"+soon+"/status",{method:"PATCH",body:JSON.stringify({status})});
  assert.equal((await update("farfield","complete")).status,404);
  assert.equal((await update("heptagram","invalid")).status,400);
  assert.equal((await call("/heptagram/queue/"+soon+"/status",{method:"PATCH",headers:{},body:'{"status":"complete"}'})).status,401);
  for (const status of ["in_progress","complete","wont_do","new"]) {
    const res = await update("heptagram",status);
    assert.equal(res.status,200);
    const changed = await res.json();
    assert.equal(changed.status,status);
    assert.equal(changed.message_id,soon);
    const duplicate = await (await update("heptagram",status)).json();
    assert.equal(changed.status_updated_at,duplicate.status_updated_at);
    const filtered = await (await call("/heptagram/queue?status="+status)).json();
    assert.ok(filtered.items.some(x=>x.message_id===soon));
  }
  // Recreating queue objects never loses status or resets their sequence.
  assert.equal((await createHeptagramQueue(config).list(0,10)).items.length,2);
  await assert.rejects(pool.query("DELETE FROM work_queue_items"),error=>error.code==="42501");
  assert.equal(fs.readFileSync(legacyFile,"utf8"),legacyBytes);
});
