import test from "node:test";
import assert from "node:assert/strict";
import {authFailureStatus} from "../lib/workspace/authStatus.ts";
import {compactProfiles} from "../lib/workspace/profileCache.ts";
import {BackgroundSaveQueue} from "../lib/workspace/saveQueue.ts";

test("transient authentication errors never become invalid session responses",()=>{
  for(const status of [0,429,500,502,503,504])assert.equal(authFailureStatus({status}),503);
  assert.equal(authFailureStatus(new Error("network down")),503);
  assert.equal(authFailureStatus({status:401}),401);
  assert.equal(authFailureStatus({status:403}),401);
  assert.equal(authFailureStatus({status:400,code:"bad_jwt"}),401);
  assert.equal(authFailureStatus({status:400,code:"refresh_token_not_found"}),401);
});
function player(uid){
  return {uid,name:"Player "+uid,nickname:"",relationship:"Friend",origin:"Co-op",gender:"M",tags:"tag",
    note:"public",friendNote:"friend",privateNote:"private",gameId:"name",dob:"2001-01-01",friend_status:"",file:"file",
    firstEncounter:"2026-01-01",encounters:["2026-01-02","2026-01-01"],starred:true,detailsLoaded:true,
    encounterRecords:[{id:"1",occurredAt:"2026-01-02"}]};
}
const fixture=()=>({players:[player("1"),player("2"),player("3")],categories:[{id:"cat",label:"My category",uids:["1","2"]}],
  history:["1","2","3"].map(uid=>({uid,name:"Player "+uid,timestamp:"2026-01-02",message:"Change"})),activityLoaded:false});
test("eviction keeps selected profile, directory, counts, categories and matching history",()=>{
  const source=fixture();const next=compactProfiles(source,new Set(["2"]),1,false);
  assert.equal(next.players.length,3);assert.equal(next.players[1],source.players[1]);assert.equal(next.categories,source.categories);
  for(const p of [next.players[0],next.players[2]]){
    assert.equal(p.detailsLoaded,false);assert.equal(p.note,"");assert.equal(p.friendNote,"");assert.equal(p.privateNote,"");
    assert.equal(p.lastEncounter,"2026-01-02");assert.equal(p.encounterCount,2);assert.deepEqual(p.encounters,[]);
    assert.equal(p.tags,"tag");assert.equal(p.gender,"M");assert.equal(p.starred,true);
  }
  assert.deepEqual(next.history.map(h=>h.uid),["2"]);assert.equal(source.players[0].privateNote,"private");
  assert.equal(compactProfiles(next,new Set(["2"]),1,false),next);
});
test("full activity stays complete until explicitly released",()=>{
  const source={...fixture(),activityLoaded:true};
  const next=compactProfiles(source,new Set(["2"]),1,false);
  assert.equal(next.history,source.history);assert.equal(next.activityLoaded,true);
  const hidden=compactProfiles(next,new Set(["2"]),1,true);
  assert.equal(hidden.activityLoaded,false);assert.deepEqual(hidden.history.map(h=>h.uid),["2"]);
});
test("read-cache eviction never touches queued or in-flight writes",async()=>{
  let resolve;
  const queue=new BackgroundSaveQueue(0,(n,action)=>n+action,{mutate:()=>new Promise(r=>{resolve=r}),merge:(n,delta)=>n+delta,reload:async()=>0});
  assert.equal(queue.enqueue(2,"write"),true);
  assert.equal(queue.compact(()=>99),false);assert.equal(queue.getSnapshot().visible,2);
  resolve(2);await new Promise(r=>setImmediate(r));
  assert.equal(queue.getSnapshot().confirmed,2);assert.equal(queue.compact(()=>1),true);
});

test("secure-origin session storage is retained and can be explicitly cleared",async()=>{
  const {canRememberSession,hasRememberedSession,clearRememberedSession,rememberedSessionKey}=await import("../lib/workspace/rememberSession.ts");
  const data=new Map();
  globalThis.window={isSecureContext:true,localStorage:{
    setItem:(key,value)=>data.set(key,value),getItem:key=>data.get(key)??null,removeItem:key=>data.delete(key),
  }};
  try{
    assert.equal(canRememberSession(),true);assert.equal(hasRememberedSession(),false);
    data.set(rememberedSessionKey,"mock-session");data.set(rememberedSessionKey+"-user","mock-user");
    assert.equal(hasRememberedSession(),true);
    window.isSecureContext=false;assert.equal(canRememberSession(),false);assert.equal(hasRememberedSession(),false);
    window.isSecureContext=true;clearRememberedSession();assert.equal(data.size,0);
  }finally{delete globalThis.window}
});
