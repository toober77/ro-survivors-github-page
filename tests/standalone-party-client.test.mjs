import test from "node:test";
import assert from "node:assert/strict";
import {WebSocket} from "ws";
import {createPartyServer} from "../server/party-server.mjs";
import {openParty,partyServerURL,partyHeartbeat,savedParty} from "../ro-survivors-frontend-2026-12-02/standalone-party-client.js";
import {PARTY_VERSION} from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";

const profile=name=>({name:"玩家"+name,look:{job:"swordsman",gender:"m",equip:{}}});
async function until(predicate){const end=Date.now()+5000;while(!predicate()){if(Date.now()>end)throw Error("party client did not converge");await new Promise(r=>setTimeout(r,10));}}

test("browser transport connects three guests, relays combat, and rejoins its original slot after a drop",async t=>{
  const app=createPartyServer(),url=await app.listen();t.after(()=>app.close());
  const sockets=[],clients=[],events=[[],[],[]];
  class LocalSocket extends WebSocket {constructor(url){super(url,{origin:"http://127.0.0.1"});sockets.push(this);}}
  const make=async(index,code)=>{
    const client=await openParty({serverUrl:url,profile:profile(["甲","乙","丙"][index]),code,WebSocketImpl:LocalSocket,
      onStart:room=>events[index].push({kind:"start",room}),onError:reason=>events[index].push({kind:"error",reason})});
    clients.push(client);t.after(()=>client.close());await until(()=>client.online);return client;
  };
  const a=await make(0,null),b=await make(1,a.room.code),c=await make(2,a.room.code);
  await until(()=>a.room.members.length===3&&a.room.members.every(m=>m.online));
  for(const peer of clients)peer.ready(true);
  await until(()=>a.room.members.every(m=>m.ready));a.start();
  await until(()=>events.every(list=>list.some(e=>e.kind==="start")));
  const links=clients.map((peer,index)=>peer.createRunLink({
    welcome:(me,host,mates)=>events[index].push({kind:"welcome",me,host,mates}),host:mid=>events[index].push({kind:"host",mid}),
    join(){},leave(){},data:(from,data)=>events[index].push({kind:"data",from,data}),status(){},chat(){},fatal:reason=>events[index].push({kind:"fatal",reason}),
  }));
  await until(()=>links.every(link=>link.online));
  links[1].send({k:"me",x:100,y:200,f:0,hp:100,mhp:100});
  await until(()=>events[0].some(e=>e.kind==="data"&&e.from===2));
  sockets[0].terminate();
  await until(()=>events[1].some(e=>e.kind==="host"&&e.mid===2));
  await until(()=>events[0].filter(e=>e.kind==="welcome").length===2&&links[0].online);
  const rejoined=events[0].filter(e=>e.kind==="welcome").at(-1);
  assert.equal(rejoined.me,1);assert.equal(rejoined.host,2);
  assert.deepEqual(events.flat().filter(e=>["fatal","error"].includes(e.kind)),[]);
});

test("browser configuration permits secure endpoints and loopback development only",()=>{
  assert.equal(partyServerURL("https://battle.example.com").href,"https://battle.example.com/");
  assert.equal(partyServerURL("http://127.0.0.1:8787").protocol,"http:");
  for(const url of ["http://battle.example.com","javascript:alert(1)","https://user:password@battle.example.com","https://battle.example.com/?token=secret"])
    assert.throws(()=>partyServerURL(url));
});

test("a finished battle keeps the party: everyone returns to the lobby and can go again",async t=>{
  const app=createPartyServer(),url=await app.listen();t.after(()=>app.close());
  class LocalSocket extends WebSocket {constructor(url){super(url,{origin:"http://127.0.0.1"});}}
  const starts=[[],[]],errors=[];
  const make=async(index,code)=>{
    const client=await openParty({serverUrl:url,profile:profile(["甲","乙"][index]),code,WebSocketImpl:LocalSocket,
      onStart:room=>starts[index].push(room.run),onError:reason=>errors.push(reason)});
    t.after(()=>client.close());await until(()=>client.online);return client;
  };
  const a=await make(0,null),b=await make(1,a.room.code),clients=[a,b];
  const run=async()=>{
    await until(()=>a.room.phase==="lobby"&&a.room.members.length===2&&a.room.members.every(m=>m.online));
    for(const peer of clients)peer.ready(true);
    await until(()=>a.room.members.every(m=>m.ready));
    const before=starts[0].length;a.start();await until(()=>starts.every(list=>list.length>before));
    const ended=[0,0];
    const links=clients.map((peer,index)=>peer.createRunLink({welcome(){},host(){},join(){},leave(){},status(){},chat(){},fatal(){},
      data:(from,data)=>{if(data.k==="over")ended[index]++;}}));
    await until(()=>links.every(link=>link.online));
    return {links,ended};
  };
  let {links,ended}=await run();
  links[0].send({k:"over",win:true});
  await until(()=>ended[1]===1&&a.room.phase==="finished");
  // Leader returns first, the room is ready for another run; the other still sees results.
  assert.equal(a.backToLobby(),true);links[0].close();
  await until(()=>b.room.phase==="lobby");
  assert.equal(a.closed,false);assert.equal(links[0].online,false,"the old battle link no longer speaks for the party");
  assert.equal(b.backToLobby(),true);links[1].close();
  assert.deepEqual(a.room.members.map(m=>m.ready),[false,false]);
  ({links}=await run());
  assert.equal(starts[0].length,2);assert.notEqual(starts[0][0],starts[0][1]);
  // Quitting mid-battle still leaves the party.
  assert.equal(b.backToLobby(),false);assert.equal(b.closed,true);
  await until(()=>a.room.members.length===1);
  assert.deepEqual(errors,[]);
});

test("browser transport reports a hidden tab so the room moves the battle host",async t=>{
  const app=createPartyServer(),url=await app.listen();t.after(()=>app.close());
  class LocalSocket extends WebSocket {constructor(url){super(url,{origin:"http://127.0.0.1"});}}
  class FakeDocument extends EventTarget {visibilityState="visible";}
  const docs=[new FakeDocument(),new FakeDocument()],events=[[],[]],clients=[];
  for(const [index,doc] of docs.entries()){
    const client=await openParty({serverUrl:url,profile:profile(["甲","乙"][index]),code:clients[0]?.room.code??null,WebSocketImpl:LocalSocket,documentImpl:doc,
      onStart:room=>events[index].push({kind:"start",room})});
    clients.push(client);t.after(()=>client.close());await until(()=>client.online);
  }
  await until(()=>clients[0].room.members.length===2&&clients[0].room.members.every(m=>m.online));
  for(const peer of clients)peer.ready(true);
  await until(()=>clients[0].room.members.every(m=>m.ready));clients[0].start();
  await until(()=>events.every(list=>list.some(e=>e.kind==="start")));
  const links=clients.map((peer,index)=>peer.createRunLink({
    welcome:(me,host)=>events[index].push({kind:"welcome",me,host}),host:(mid,why)=>events[index].push({kind:"host",mid,why}),
    join(){},leave(){},data(){},status(){},chat(){},fatal:reason=>events[index].push({kind:"fatal",reason}),
  }));
  await until(()=>links.every(link=>link.online));
  assert.equal(events[0].find(e=>e.kind==="welcome").host,1);
  docs[0].visibilityState="hidden";docs[0].dispatchEvent(new Event("visibilitychange"));
  await until(()=>events.every(list=>list.some(e=>e.kind==="host"&&e.mid===2&&e.why==="away")));
  docs[0].visibilityState="visible";docs[0].dispatchEvent(new Event("visibilitychange"));
  docs[1].visibilityState="hidden";docs[1].dispatchEvent(new Event("visibilitychange"));
  await until(()=>events[1].some(e=>e.kind==="host"&&e.mid===1&&e.why==="away"));
  assert.deepEqual(events.flat().filter(e=>e.kind==="fatal"),[]);
});

const memoryStorage=(entries=[])=>{const map=new Map(entries);return {getItem:key=>map.has(key)?map.get(key):null,setItem:(key,value)=>map.set(key,String(value)),removeItem:key=>map.delete(key),entries:()=>[...map]};};

test("a reloaded page reconnects to its saved slot and role instead of joining again",async t=>{
  const app=createPartyServer(),url=await app.listen();t.after(()=>app.close());
  const sockets=[];let blocked=false;
  // After the "reload" the old page is gone: its sockets can no longer reach the service.
  class LocalSocket extends WebSocket {constructor(target){super(blocked?"ws://127.0.0.1:9/":target,{origin:"http://127.0.0.1"});sockets.push(this);}}
  const storeA=memoryStorage(),errors=[];
  const a=await openParty({serverUrl:url,profile:profile("甲"),WebSocketImpl:LocalSocket,storage:storeA});t.after(()=>a.close());
  const b=await openParty({serverUrl:url,profile:profile("乙"),code:a.room.code,WebSocketImpl:LocalSocket,storage:memoryStorage()});t.after(()=>b.close());
  await until(()=>a.online&&b.online&&b.room.members.length===2);
  assert.equal(savedParty(url,profile("甲").name,storeA)?.mid,1);
  assert.equal(savedParty(url,profile("乙").name,storeA),null,"another character does not pick up this slot");
  const storeB=memoryStorage(storeA.entries());
  blocked=true;sockets[0].terminate();
  await until(()=>b.room.members.some(m=>m.mid===1&&!m.online));
  const again=await openParty({serverUrl:url,profile:profile("甲"),saved:savedParty(url,profile("甲").name,storeB),WebSocketImpl:class extends WebSocket{constructor(target){super(target,{origin:"http://127.0.0.1"});}},storage:storeB,
    onError:reason=>errors.push(reason)});
  await until(()=>again.online&&again.room?.members.every(m=>m.online));
  assert.equal(again.me,1);assert.equal(again.room.leader,1);assert.equal(again.room.members.length,2);
  again.close();
  assert.equal(savedParty(url,profile("甲").name,storeB),null,"leaving forgets the slot");
  // A slot the service no longer holds fails as expired and is forgotten.
  const stale={...savedParty(url,profile("甲").name,storeA),token:"x".repeat(32)};
  const storeC=memoryStorage([["ro-party-session",JSON.stringify(stale)]]);
  await openParty({serverUrl:url,profile:profile("甲"),saved:stale,WebSocketImpl:class extends WebSocket{constructor(target){super(target,{origin:"http://127.0.0.1"});}},storage:storeC,onError:reason=>errors.push(reason)});
  await until(()=>errors.length===1);
  assert.deepEqual(errors,["expired"]);assert.deepEqual(storeC.entries(),[]);
});

test("heartbeat drops the connection only after a ping goes unanswered",()=>{
  let beat=partyHeartbeat(10_000,9_000,0);
  assert.deepEqual(beat,{offline:false,pingSentAt:10_000});
  // A background tab's timer comes back a minute later: the last reply is old, but nothing is owed.
  beat=partyHeartbeat(70_000,10_050,beat.pingSentAt);
  assert.deepEqual(beat,{offline:false,pingSentAt:70_000});
  // That ping goes unanswered: keep pinging, measured from the first unanswered one.
  assert.deepEqual(partyHeartbeat(75_000,10_050,70_000),{offline:false,pingSentAt:70_000});
  assert.deepEqual(partyHeartbeat(82_001,10_050,70_000),{offline:true,pingSentAt:70_000});
});

test("retryable closes reconnect, and a hidden tab does not give up its slot",t=>{
  t.mock.timers.enable({apis:["setTimeout","setInterval","Date"],now:1_000_000});
  const sockets=[],errors=[];
  class FakeSocket extends EventTarget {
    readyState=0;sent=[];
    constructor(){super();sockets.push(this);}
    send(value){this.sent.push(JSON.parse(value));}
    close(){this.drop(1005);}
    drop(code){if(this.readyState===3)return;this.readyState=3;this.dispatchEvent(Object.assign(new Event("close"),{code}));}
    open(){this.readyState=1;this.dispatchEvent(new Event("open"));}
    message(value){this.dispatchEvent(Object.assign(new Event("message"),{data:JSON.stringify(value)}));}
  }
  class FakeDocument extends EventTarget {visibilityState="visible";}
  const doc=new FakeDocument(),show=state=>{doc.visibilityState=state;doc.dispatchEvent(new Event("visibilitychange"));};
  let client;
  openParty({serverUrl:"http://127.0.0.1:8787",profile:profile("甲"),saved:{code:"ABCDEF",mid:1,token:"t".repeat(32)},WebSocketImpl:FakeSocket,documentImpl:doc,storage:null,
    onError:reason=>errors.push(reason)}).then(value=>{client=value;});
  const room={v:PARTY_VERSION,code:"ABCDEF",phase:"lobby",leader:1,host:1,members:[]};
  sockets[0].open();assert.equal(sockets[0].sent[0].t,"hello");sockets[0].message({t:"welcome",me:1,room});
  // The service's rate-limit and slow-connection closes keep the slot.
  sockets[0].drop(4003);t.mock.timers.tick(500);
  assert.equal(sockets.length,2);
  sockets[1].drop(4002);t.mock.timers.tick(1000);
  assert.equal(sockets.length,3);
  // Hidden past the 25 s reconnect deadline: keep trying rather than give up.
  show("hidden");t.mock.timers.setTime(Date.now()+30_000);
  sockets[2].drop(1006);t.mock.timers.tick(5000);
  assert.equal(sockets.length,4);assert.deepEqual(errors,[]);
  // Back in the foreground: reconnect at once, with a fresh window.
  show("visible");
  assert.equal(sockets.length,5);
  sockets[4].drop(1006);t.mock.timers.tick(5000);
  assert.equal(sockets.length,6);assert.deepEqual(errors,[]);
  t.mock.timers.setTime(Date.now()+10_000);sockets[5].drop(1006);
  assert.deepEqual(errors,["expired"]);
  client?.close();
});
