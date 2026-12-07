const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createAdminDiscord } = require("../src/adminDiscord");
const { startFeedbackBridge } = require("../src/feedbackBridge");
const { SUPPORTED_GUILD: guildId } = require("../src/manualRouting");
const user = { id: "100" };
const start = Date.parse("2026-12-05T00:00:00Z");
const snow = (ms, n=0) => ((BigInt(ms-1420070400000) << 22n) + BigInt(n)).toString();
const col = items => new Map(items.map(m => [m.id,m]));
const mkChannel = (id, type, extras={}) => ({
  id, type, name: "channel-" + id, guildId, permissionsFor: () => ({has: () => true}), ...extras,
});
function mkMessage(c, elapsed, content, n=0) {
  return { id: snow(start+elapsed,n), guildId, channelId:c.id, createdTimestamp: start+elapsed, content,
    author: {id:"101",username:"tester"}, attachments: col([{id:"200",url:"https://cdn.discordapp.com/example.png",name:"example.png"}]) };
}
function fixture(...items) {
  const channels = col(items);
  return { user, isReady:()=>true, channels:{fetch:async id=>channels.get(id)},
    guilds:{fetch:async()=>({id:guildId,channels:{fetch:async()=>channels}})} };
}
test("channel discovery hides forbidden channels and other guilds", async () => {
  const hidden = mkChannel("101",0,{permissionsFor:()=>({has:()=>false})});
  const foreign = mkChannel("102",0,{guildId:"999"});
  const readable = mkChannel("103",0,{messages:{fetch(){}}});
  const admin = createAdminDiscord(fixture(hidden,foreign,readable));
  assert.deepEqual((await admin("channels",{})).channels.map(c=>c.id),["103"]);
  await assert.rejects(admin("history",{channel_id:"102"}),/inaccessible/);
  await assert.rejects(admin("get",{url:"https://discord.com/channels/999/103/123"}),/configured Discord server/);
});
test("history paginates bounded date windows and keeps source links and attachments", async () => {
  const channel = mkChannel("116",0);
  const all = [mkMessage(channel,0,"first"),mkMessage(channel,0,"second",1),mkMessage(channel,1,"third"),mkMessage(channel,2,"excluded")];
  channel.messages={fetch:async args => args.message ? all.find(m=>m.id===args.message) :
    col(all.filter(m=>!args.before || BigInt(m.id)<BigInt(args.before)).reverse().slice(0,args.limit))};
  const admin = createAdminDiscord(fixture(channel));
  const args = {channel_id:channel.id,since:new Date(start).toISOString(),until:new Date(start+2).toISOString(),limit:2};
  const first=await admin("history",args);
  assert.deepEqual(first.messages.map(m=>m.content),["third","second"]);
  assert.equal(first.messages[0].attachments[0].name,"example.png");
  assert.equal(first.complete,false);
  const next=await admin("history",{...args,before:first.next_before});
  assert.deepEqual(next.messages.map(m=>m.content),["first"]);
  assert.equal(next.complete,true);
  const exact=await admin("get",{url:first.messages[0].url});
  assert.equal(exact.message.content,"third");
});
test("forum tickets retain active and archived identity with explicit continuation", async () => {
  const parent=mkChannel("117",15);
  const active=mkChannel("118",11,{parentId:parent.id});
  const archived=mkChannel("119",11,{parentId:parent.id,archived:true,archiveTimestamp:start});
  const other=mkChannel("120",11,{parentId:"121"});
  parent.threads={fetchActive:async()=>({threads:col([active,other])}),fetchArchived:async()=>({threads:col([archived]),hasMore:true})};
  const admin=createAdminDiscord(fixture(parent));
  assert.deepEqual((await admin("threads",{channel_id:parent.id})).threads.map(c=>c.id),["118"]);
  const list=await admin("threads",{channel_id:parent.id,mode:"archived"});
  assert.deepEqual(list.threads.map(c=>c.id),["119"]);
  assert.equal(list.next_before,new Date(start).toISOString());
  assert.equal(list.complete,false);
});
test("write uses exact text, suppresses pings, enforces nonce and never unarchives", async () => {
  const c=mkChannel("201",0);
  const parent=mkChannel("202",0);
  const archived=mkChannel("203",11,{parentId:parent.id,archived:true});
  let send;
  c.send=archived.send=async options=>{send=options;return {...mkMessage(c,0,options.content),author:user};};
  const admin=createAdminDiscord(fixture(c,parent,archived));
  const args={channel_id:c.id,text:"  @everyone hello",request_id:"test-send-123456789"};
  await assert.rejects(admin("send",{...args,channel_id:archived.id}),/never reopened/);
  assert.equal(send,undefined);
  const sent=await admin("send",args);
  assert.deepEqual(send,{content:args.text,allowedMentions:{parse:[],repliedUser:false},nonce:args.request_id,enforceNonce:true});
  assert.equal(sent.message.content,args.text);
});
test("only the separate admin credential reaches live Discord through the loopback bridge", async t => {
  const ingest="i".repeat(32), admin="a".repeat(32);
  const server=startFeedbackBridge(fixture(),{}, {feedbackIngestToken:ingest,discordAdminToken:admin},console,0);
  t.after(()=>{server.closeAllConnections?.();return new Promise(r=>server.close(r));});
  await once(server,"listening");
  const url="http://127.0.0.1:"+server.address().port+"/admin-discord/channels";
  const request=(token,headers={})=>fetch(url,{method:"POST",body:"{}",headers:{"content-type":"application/json",authorization:"Bearer "+token,...headers}});
  assert.equal((await request(ingest)).status,401);
  assert.equal((await request(admin,{origin:"https://example.com"})).status,403);
  const authorized=await request(admin);
  assert.equal(authorized.status,200);
  assert.equal((await authorized.json()).guild_id,guildId);
});
