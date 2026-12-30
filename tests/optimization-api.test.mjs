// Integration smoke test against a local mock of Auth/PostgREST.
// Builds an isolated mock artifact; no actual Supabase credentials or records are used.
// Run on a disposable checkout; rebuild with your real environment before deployment.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import {spawn} from "node:child_process";
import {mkdtemp,cp,symlink,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {once} from "node:events";
import {setTimeout as delay} from "node:timers/promises";

test("bootstrap preserves access boundaries and distinguishes outages",async()=>{
  let identityReads=0,unavailable=false;
  const mock=http.createServer(async(req,res)=>{
    const send=(status,body)=>{res.writeHead(status,{"Content-Type":"application/json"});res.end(JSON.stringify(body));};
    const path=new URL(req.url,"http://localhost").pathname;
    if(path==="/auth/v1/user"){
      identityReads++;
      if(unavailable)return send(503,{message:"Unavailable",code:"unexpected_failure"});
      let role;try{role=JSON.parse(Buffer.from(req.headers.authorization.split(".")[1],"base64url")).sub;}catch{}
      if(!["admin","friend","outsider"].includes(role))return send(401,{message:"Invalid token",code:"bad_jwt"});
      return send(200,{id:role,aud:"authenticated",role:"authenticated",email:role+"@example.test",app_metadata:{},user_metadata:{}});
    }
    let body="";for await(const part of req)body+=part;
    const data=JSON.parse(body||"{}");
    if(path.endsWith("/celestial_admin_directory_v3"))return send(200,data.p_user_id==="admin"?{
      allowed:true,players:[{uid:"123",name:"Admin Player",gender:"M",relationship:"Friend"}],starred:[],custom:[]
    }:{allowed:false});
    if(path.endsWith("/celestial_friend_directory"))return send(200,data.p_user_id==="friend"?{
      allowed:true,players:[{uid:"123",name:"Friend-visible Player",nickname:"Sam",firstMet:"2026-01-01",privateNote:"not permitted"}]
    }:{allowed:false});
    if(path.endsWith("/celestial_admin_profile_v1"))return send(200,{allowed:false});
    return send(404,{message:"Not implemented"});
  });
  mock.listen(0,"127.0.0.1");await once(mock,"listening");
  const port=mock.address().port;
  const reserve=http.createServer();reserve.listen(0,"127.0.0.1");await once(reserve,"listening");
  const appPort=reserve.address().port;await new Promise(r=>reserve.close(r));
  // Next inlines NEXT_PUBLIC variables at build time. Build in a temporary
  // directory with mock values, never overwrite the developer's production build.
  const work=await mkdtemp(join(tmpdir(),"celestial-api-test-"));
  let child;
  const env={...process.env,NEXT_PUBLIC_CELESTIAL_STAGING_URL:"http://127.0.0.1:"+port,NEXT_PUBLIC_CELESTIAL_STAGING_PUBLISHABLE_KEY:"mock-publishable",CELESTIAL_STAGING_SECRET_KEY:"mock-secret",NEXT_TELEMETRY_DISABLED:"1"};
  const nextBin=resolve("node_modules/next/dist/bin/next");
  const origin="http://127.0.0.1:"+appPort;
  const jwt=role=>[Buffer.from(JSON.stringify({alg:"HS256",typ:"JWT"})).toString("base64url"),Buffer.from(JSON.stringify({sub:role,exp:Math.floor(Date.now()/1000)+3600})).toString("base64url"),"mock"].join(".");
  const request=(path,token)=>fetch(origin+"/api/staging/"+path,{headers:token?{Authorization:"Bearer "+jwt(token)}:{}});
  try{
    for(const path of ["app","components","lib","package.json","package-lock.json","next.config.js","next-env.d.ts","tsconfig.json","postcss.config.js","tailwind.config.js"])await cp(path,join(work,path),{recursive:true});
    await symlink(resolve("node_modules"),join(work,"node_modules"),"junction");
    const build=spawn(process.execPath,[nextBin,"build","--webpack"],{cwd:work,env,stdio:"inherit"});
    assert.equal((await once(build,"exit"))[0],0,"mock production build");
    child=spawn(process.execPath,[nextBin,"start","--hostname","127.0.0.1","--port",String(appPort)],{cwd:work,env,stdio:"ignore"});
    for(let i=0;;i++){
      try{await fetch(origin);break;}catch{if(i===100)throw new Error("Next did not start; run npm run build first.");await delay(100);}
    }
    assert.equal((await request("workspace?bootstrap=1")).status,401);
    let res=await request("workspace?bootstrap=1","admin");
    assert.equal(res.status,200);assert.equal((await res.json()).players[0].name,"Admin Player");
    assert.match(res.headers.get("cache-control"),/no-store/);
    const before=identityReads;
    res=await request("workspace?bootstrap=1","friend");
    assert.equal(res.status,200);assert.deepEqual(await res.json(),{role:"friend",players:[{uid:"123",name:"Friend-visible Player",nickname:"Sam",firstMet:"2026-01-01"}]});
    assert.equal(identityReads-before,1,"friend bootstrap verifies identity only once");
    assert.equal((await request("workspace","friend")).status,403);
    assert.equal((await request("workspace?player=123","friend")).status,403);
    assert.equal((await request("workspace?bootstrap=1","outsider")).status,403);
    assert.equal((await request("workspace?bootstrap=1","invalid")).status,401);
    unavailable=true;
    assert.equal((await request("workspace?bootstrap=1","admin")).status,503);
    assert.equal((await request("friends","friend")).status,503);
  }finally{
    if(child){child.kill();await once(child,"exit").catch(()=>{});}
    await new Promise(r=>mock.close(r));await rm(work,{recursive:true,force:true});
  }
});
