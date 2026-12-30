import {readFriendDirectory} from "@/lib/workspace/readFriendDirectory";
import { authFailureStatus } from "@/lib/workspace/authStatus";
import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { blankPlayer, genderValue, pipeValues, isGenderTag, parseCategories, editableFields, fieldLabels, fieldChanges, textValue, validDateOnly, formatDate, formatTime, type Player, type Change, type WorkspaceState } from "@/lib/workspace/model";

import type { WorkspaceDelta } from "@/lib/workspace/delta";
import { ServerTimings } from "@/lib/workspace/serverTimings";

export const dynamic = "force-dynamic";
function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, private" } });
}
async function verifyIdentity(request: NextRequest,timing:ServerTimings) {
  const url = process.env.NEXT_PUBLIC_CELESTIAL_STAGING_URL;
  const publishable = process.env.NEXT_PUBLIC_CELESTIAL_STAGING_PUBLISHABLE_KEY;
  const secret = process.env.CELESTIAL_STAGING_SECRET_KEY;
  if (!url || !publishable || !secret) return { response:reply({error:"Staging configuration is incomplete."},503) };
  const token=request.headers.get("authorization")?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) return { response:reply({error:"Sign in required."},401) };
  const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
  const {data,error}=await timing.measure("auth",()=>createClient(url,publishable,options).auth.getUser(token));
  if(error||!data.user){const status=error?authFailureStatus(error):401;return {response:reply({error:status===401?"Invalid or expired session.":"Authentication temporarily unavailable."},status)};}
  const server=createClient(url,secret,options);
  return {server,userId:data.user.id};
}
async function authorize(request:NextRequest,timing:ServerTimings){
  const identity=await verifyIdentity(request,timing);
  if(identity.response)return {response:identity.response};
  const server=identity.server!;
  const member=await timing.measure("membership",()=>server.from("workspace_members").select("role").eq("user_id",identity.userId!).maybeSingle());
  if(member.error)return {response:reply({error:"Cannot verify workspace membership."},503)};
  if(member.data?.role!=="admin")return {response:reply({error:"Admin membership required."},403)};
  return {server,userId:identity.userId!};
}

const fields=editableFields;
const labels=fieldLabels;
type Row=Record<string,unknown>;
const str=textValue;
const PLAYER_COLUMNS="id,uid,name,nickname,relationship,origin,gender,tags,note,friendNote,privateNote,gameId,dob,friend_status,file,deleted_at";
const rel=(v:unknown):v is string=>typeof v==="string"&&v.length<=500;

// Page through PostgREST instead of silently truncating at its default row limit.
// Timelines are scoped to the currently opened profile or Activity view.
async function readRows(server:SupabaseClient, table:string, columns:string, active=false, playerId?:string|number):Promise<Row[]>{
  const rows:Row[]=[];
  for(let offset=0;;offset+=500){
    let query=server.from(table).select(columns).order("id",{ascending:true});
    if(active)query=query.is("deleted_at",null);
    if(playerId!==undefined)query=query.eq("player_id",playerId);
    const {data,error}=await query.range(offset,offset+499);
    if(error||!data)throw new Error("Unable to read staging records.");
    rows.push(...(data as unknown as Row[]));
    if(data.length<500)return rows;
  }
}
// Shared mapping keeps initial loads and individual-player confirmations identical.
function assemble(records:Row[],encounters:Row[],history:Row[],starred:unknown,custom:unknown):WorkspaceState{
  const stars=new Set<string>(Array.isArray(starred)?starred.filter((v):v is string=>typeof v==="string"):[]);
  const byId=new Map<string,Player>();
  for(const r of records){
    const p:Player={uid:str(r.uid),name:str(r.name),nickname:str(r.nickname),relationship:str(r.relationship),
      origin:str(r.origin),gender:genderValue(r.gender),tags:str(r.tags),note:str(r.note),friendNote:str(r.friendNote),privateNote:str(r.privateNote),gameId:str(r.gameId),dob:str(r.dob),friend_status:str(r.friend_status),file:str(r.file),
      starred:stars.has(str(r.uid)),firstEncounter:"",encounters:[],encounterRecords:[],detailsLoaded:true,archivedAt:str(r.deleted_at)};
    byId.set(String(r.id),p);
  }
  const changes:Change[]=[];
  for(const e of encounters){
    const p=byId.get(String(e.player_id));
    if(!p)continue;
    const timestamp=str(e.occurred_at);
    if(!e.removed_at){p.encounters.push(timestamp);p.encounterRecords!.push({id:String(e.id),occurredAt:timestamp});}
    const original=str(e.original_occurred_at)||timestamp;
    changes.push({uid:p.uid,name:p.name,timestamp:str(e.created_at)||timestamp,message:(e.source==="legacy-file"?"Legacy encounter imported":"Encounter logged")+" · "+formatDate(original)+" "+formatTime(original)+" IST"});
  }
  for(const p of byId.values()){
    p.encounters.sort((a,b)=>Date.parse(b)-Date.parse(a));
    p.encounterRecords!.sort((a,b)=>Date.parse(b.occurredAt)-Date.parse(a.occurredAt));
    p.firstEncounter=p.encounters[p.encounters.length-1]??"";
    p.encounterCount=p.encounters.length;p.lastEncounter=p.encounters[0]??"";
  }
  for(const h of history){
    const p=byId.get(String(h.player_id));
    if(!p)continue;
    const before=(h.before_value??{}) as Row, after=(h.after_value??{}) as Row;
    const timestamp=str(h.changed_at);
    const messages=h.action==="insert"?["Player added"]:fieldChanges(before,after);
    if(h.action!=="insert"&&!!before.deleted_at!==!!after.deleted_at)messages.push(after.deleted_at?"Player archived":"Player restored");
    if(typeof before.encounter_corrected==="string"&&typeof after.encounter_corrected==="string")messages.push("First encounter corrected: "+formatDate(before.encounter_corrected)+" "+formatTime(before.encounter_corrected)+" → "+formatDate(after.encounter_corrected)+" "+formatTime(after.encounter_corrected)+" IST");
    const encounterLabel=(value:string)=>formatDate(value)+" "+formatTime(value)+" IST";
    if(typeof before.encounter_at==="string"&&typeof after.encounter_at==="string"&&after.encounter_event==="edit")messages.push("Encounter edited: "+encounterLabel(before.encounter_at)+" → "+encounterLabel(after.encounter_at));
    if(typeof before.encounter_at==="string"&&after.encounter_event==="remove")messages.push("Encounter removed: "+encounterLabel(before.encounter_at));
    for(const message of messages)changes.push({uid:p.uid,name:str(after.name)||p.name,timestamp,message});
  }
  changes.sort((a,b)=>Date.parse(b.timestamp)-Date.parse(a.timestamp));
  return {players:[...byId.values()],history:changes,categories:parseCategories(custom)};
}
const DIRECTORY_MISSING="Run staging migration 004_directory.sql first.";
const ADMIN_READ_MISSING="Run staging migrations 007_workspace_parity.sql and 008_encounter_management.sql first.";
async function readDirectory(server:SupabaseClient,userId:string,timing:ServerTimings):Promise<WorkspaceState|null>{
  const records:Row[]=[];
  let starred:unknown,custom:unknown;
  let dbMembership=0,dbDirectory=0,dbCategories=0;
  for(let offset=0;;offset+=1000){
    const {data,error}=await server.rpc("celestial_admin_directory_v3",{p_user_id:userId,p_offset:offset});
    if(error?.code==="PGRST202")throw new Error(ADMIN_READ_MISSING);
    if(error||!data||typeof data!=="object")throw new Error("Unable to read directory.");
    const page=data as Row;
    if(page.allowed===false)return null;
    if(page.allowed!==true||!Array.isArray(page.players)||page.players.length>1000)throw new Error("Invalid directory response.");
    records.push(...page.players as Row[]);
    dbMembership+=typeof page.membership_ms==="number"?page.membership_ms:0;
    dbDirectory+=typeof page.directory_ms==="number"?page.directory_ms:0;
    dbCategories+=typeof page.categories_ms==="number"?page.categories_ms:0;
    starred=page.starred;
    custom=page.custom;
    if(page.players.length<1000)break;
  }
  timing.record("db_membership",dbMembership);
  timing.record("db_directory",dbDirectory);
  timing.record("db_categories",dbCategories);
  return {players:directoryPlayers(records,starred),history:[],activityLoaded:false,categories:parseCategories(custom)};
}
function directoryPlayers(records:Row[],starred:unknown):Player[]{
  const stars=new Set(Array.isArray(starred)?starred:[]);
  return records.map(r=>({...blankPlayer(),uid:str(r.uid),name:str(r.name),nickname:str(r.nickname),relationship:str(r.relationship),origin:str(r.origin),gender:genderValue(r.gender),tags:str(r.tags),gameId:str(r.gameId),friend_status:str(r.friend_status),file:str(r.file),starred:stars.has(str(r.uid)),firstEncounter:str(r.first_encounter),lastEncounter:str(r.last_encounter),encounterCount:Number(r.encounter_count)||0,encounters:[],detailsLoaded:false,archivedAt:str(r.deleted_at)}));
}

async function readActivity(server:SupabaseClient):Promise<WorkspaceDelta>{
  const [records,encounters,history]=await Promise.all([
    readRows(server,"nemesam","id,uid,name"),
    readRows(server,"encounters","id,player_id,occurred_at,created_at,source,original_occurred_at,removed_at"),
    readRows(server,"player_history","id,player_id,changed_at,action,before_value,after_value"),
  ]);
  return {kind:"activity",history:assemble(records,encounters,history,[],[]).history};
}
async function searchNotes(server:SupabaseClient,query:string):Promise<string[]>{
  const uids:string[]=[];
  for(let offset=0;;offset+=500){
    const {data,error}=await server.rpc("celestial_search_admin_notes",{p_query:query}).order("uid",{ascending:true}).range(offset,offset+499);
    if(error?.code==="PGRST202")throw new Error(ADMIN_READ_MISSING);
    if(error||!data)throw new Error("Unable to search notes.");
    uids.push(...(data as Row[]).map(r=>str(r.uid)));
    if(data.length<500)return uids;
  }
}

async function readPlayerDelta(server:SupabaseClient,uid:string,knownRecord?:Row):Promise<WorkspaceDelta>{
  let record=knownRecord;
  if(!record){
    const result=await server.from("nemesam").select(PLAYER_COLUMNS).eq("uid",uid).maybeSingle();
    if(result.error||!result.data)throw new Error("Unable to read affected player.");
    record=result.data as unknown as Row;
  }
  const id=record.id;
  if(typeof id!=="number"&&typeof id!=="string")throw new Error("Invalid player identity.");
  const [encounters,history,categories]=await Promise.all([
    readRows(server,"encounters","id,player_id,occurred_at,created_at,source,original_occurred_at,removed_at",false,id),
    readRows(server,"player_history","id,player_id,changed_at,action,before_value,after_value",false,id),
    server.from("categories").select("starred").eq("id","main").maybeSingle(),
  ]);
  if(categories.error)throw new Error("Unable to read starred players.");
  const state=assemble([record],encounters,history,categories.data?.starred,[]);
  return {kind:"player",player:state.players[0],history:state.history};
}

// Verify identity first, then read role + one complete profile in a single RPC.
// Older staging databases retain the previous authorized read until migration 012 is applied.
async function fastProfileReply(server:SupabaseClient,userId:string,uid:string,timing:ServerTimings){
  const result=await timing.measure("profile_rpc",()=>server.rpc("celestial_admin_profile_v1",{p_user_id:userId,p_uid:uid}));
  if(result.error?.code==="PGRST202"){
    const member=await timing.measure("membership",()=>server.from("workspace_members").select("role").eq("user_id",userId).maybeSingle());
    if(member.error)return reply({error:"Cannot verify workspace membership."},503);
    if(member.data?.role!=="admin")return reply({error:"Admin membership required."},403);
    return reply(await timing.measure("profile_legacy",()=>readPlayerDelta(server,uid)));
  }
  if(result.error||!result.data||typeof result.data!=="object")throw new Error("Unable to load profile.");
  const page=result.data as Row;
  if(page.allowed===false)return reply({error:"Admin membership required."},403);
  if(page.allowed!==true)throw new Error("Invalid profile response.");
  if(page.record===null)return reply({error:"Player not found."},404);
  if(!page.record||typeof page.record!=="object"||(page.record as Row).uid!==uid||
    !Array.isArray(page.encounters)||!Array.isArray(page.history)||!Array.isArray(page.starred))
    throw new Error("Invalid profile response.");
  const state=assemble([page.record as Row],page.encounters as Row[],page.history as Row[],page.starred,[]);
  const delta:WorkspaceDelta={kind:"player",player:state.players[0],history:state.history};
  return reply(delta);
}

async function readStarDelta(server:SupabaseClient,uid:string):Promise<WorkspaceDelta>{
  const result=await server.from("categories").select("starred").eq("id","main").maybeSingle();
  if(result.error)throw new Error("Unable to confirm star.");
  const starred=result.data?.starred;
  return {kind:"star",uid,starred:Array.isArray(starred)&&starred.includes(uid)};
}
async function readCategoryDelta(server:SupabaseClient,id:string):Promise<WorkspaceDelta>{
  const result=await server.from("categories").select("custom").eq("id","main").maybeSingle();
  if(result.error)throw new Error("Unable to confirm category.");
  return {kind:"category",id,category:parseCategories(result.data?.custom).find(c=>c.id===id)??null};
}

export async function GET(request:NextRequest){
  const timing=new ServerTimings();
  const response=await handleGet(request,timing);
  return timing.finish(response);
}
async function handleGet(request:NextRequest,timing:ServerTimings){
  try{
    const params=request.nextUrl.searchParams;
    // The directory RPC verifies admin membership and reads the directory
    // in the same DB call. Only a verified identity can reach this RPC.
    if(!params.has("player")&&params.get("activity")!=="1"&&!params.has("search")){
      const identity=await verifyIdentity(request,timing);
      if(identity.response)return identity.response;
      const state=await timing.measure("admin_directory",()=>readDirectory(identity.server!,identity.userId!,timing));
      if(state)return reply(state);
      // Bootstrap only: reuse the verified identity instead of a second HTTP/auth round trip.
      if(params.get("bootstrap")==="1"&&Array.from(params.keys()).length===1)return await timing.measure("friend_directory",()=>readFriendDirectory(identity.server!,identity.userId!));
      return reply({error:"Admin membership required."},403);
    }
    if(params.has("player")){
      const uid=params.get("player")??"";
      if(!/^\d{1,32}$/.test(uid))return reply({error:"Invalid UID."},400);
      const identity=await verifyIdentity(request,timing);
      if(identity.response)return identity.response;
      return await fastProfileReply(identity.server!,identity.userId!,uid,timing);
    }
    const auth=await authorize(request,timing);
    if(auth.response)return auth.response;
    const server=auth.server!;
    if(params.get("activity")==="1")return reply(await timing.measure("activity",()=>readActivity(server)));
    const query=(params.get("search")??"").trim();
    if(!query||query.length>300)return reply({error:"Enter a search of 1–300 characters."},400);
    return reply({uids:await timing.measure("note_search",()=>searchNotes(server,query))});
  }catch(e){return reply({error:e instanceof Error&&[DIRECTORY_MISSING,ADMIN_READ_MISSING].includes(e.message)?e.message:"Unable to load staging data."},503)}
}
export async function POST(request:NextRequest){
  const timing=new ServerTimings();
  const response=await handlePost(request,timing);
  return timing.finish(response);
}
async function handlePost(request:NextRequest,timing:ServerTimings){
  try{
    const auth=await authorize(request,timing);
    if(auth.response)return auth.response;
    const server=auth.server!;
    let raw:unknown;
    try{raw=await request.json()}catch{return reply({error:"Invalid request."},400)}
    if(!raw||typeof raw!=="object"||Array.isArray(raw))return reply({error:"Invalid request."},400);
    const a=raw as Row;
    if(a.type==="batch"){
      const operations=["archive","restore","star","unstar","category-add","tag-add","tag-toggle","relationship","relationship-toggle","origin","gender"];
      if(typeof a.operation!=="string"||!operations.includes(a.operation)||!Array.isArray(a.uids)||!a.uids.length||a.uids.length>1000||a.uids.some(u=>typeof u!=="string"||!/^\d{1,32}$/.test(u))||new Set(a.uids).size!==a.uids.length)return reply({error:"Invalid selected players."},400);
      const op=a.operation;
      const value=typeof a.value==="string"?a.value.trim():"";
      if(op==="gender"&&!["M","F","clear"].includes(value)||op.startsWith("tag-")&&isGenderTag(value))return reply({error:"Use the separate gender field for M/F."},400);
      if(["category-add","tag-add","tag-toggle","relationship","relationship-toggle","origin"].includes(op)&&(!value||value.length>(op==="category-add"?128:500)|| (op.startsWith("tag-")&&value.includes("|"))))return reply({error:"Enter a valid value."},400);
      const {data,error}=await timing.measure("batch",()=>server.rpc("celestial_workspace_batch",{p_uids:a.uids,p_operation:op,p_value:value}));
      if(error?.code==="PGRST202")return reply({error:ADMIN_READ_MISSING},503);
      if(error)return reply({error:"Batch update failed. Refresh to verify the selected players."},503);
      if(!data||!Array.isArray(data.players)||data.players.length!==a.uids.length)return reply({error:"Batch saved, but confirmation failed. Refresh to verify."},503);
      const category=parseCategories(data.category?[data.category]:[])[0];
      const delta:WorkspaceDelta={kind:"batch",players:directoryPlayers(data.players,data.starred),category,invalidateHistory:!["star","unstar","category-add"].includes(op)};
      return reply(delta);
    }
    if(["category-create","category-rename","category-delete","category-member"].includes(String(a.type))){
      if(typeof a.id!=="string"||!a.id.trim()||a.id.length>128)return reply({error:"Invalid category."},400);
      const type=String(a.type);
      const label=typeof a.label==="string"?a.label.trim():null;
      if((type==="category-create"||type==="category-rename")&&(!label||label.length>80))return reply({error:"Enter a category name of up to 80 characters."},400);
      if(type==="category-member"&&(typeof a.uid!=="string"||!/^\d{1,32}$/.test(a.uid)||typeof a.member!=="boolean"))return reply({error:"Invalid category membership."},400);
      const result=await server.rpc("celestial_category_action",{p_action:type,p_id:a.id,p_label:label,p_uid:type==="category-member"?a.uid:null,p_member:type==="category-member"?a.member:null});
      if(result.error){
        if(result.error.code==="PGRST202")return reply({error:"Run staging migration 003_categories.sql first."},503);
        if(result.error.code==="23505")return reply({error:"A category with that name or ID already exists."},409);
        if(result.error.code==="P0002")return reply({error:"Category or player not found."},404);
        return reply({error:"Unable to update category."},503);
      }
      try{return reply(await readCategoryDelta(server,a.id))}catch{return reply({error:"Category saved, but confirmation failed. Refresh to verify."},503)}
    }
    if(typeof a.uid!=="string"||!/^\d{1,32}$/.test(a.uid))return reply({error:"Enter a valid numeric UID."},400);
    const uid=a.uid;
    if(a.type==="permanent-delete"){
      if(a.confirmation!==uid||typeof a.archivedAt!=="string"||a.archivedAt.length>80||!Number.isFinite(Date.parse(a.archivedAt)))return reply({error:"Enter the exact archived player UID to confirm."},400);
      // Preserve the database timestamp precision rather than round through JS Date.
      const {error}=await server.rpc("celestial_permanently_delete_player",{p_admin_id:auth.userId!,p_uid:uid,p_confirmation:a.confirmation,p_archived_at:a.archivedAt});
      if(error?.code==="PGRST202")return reply({error:"Run staging migration 011_permanent_delete.sql first."},503);
      if(error?.code==="42501")return reply({error:"Admin membership required."},403);
      if(error?.code==="P0002")return reply({error:"Archived profile changed or no longer exists. Refresh before retrying."},409);
      if(error)return reply({error:"Unable to confirm deletion. Check database state before retrying."},503);
      const delta:WorkspaceDelta={kind:"deleted",uid};
      return reply(delta);
    }
    if(a.type==="encounter-change"){
      const previous=typeof a.previous==="string"?new Date(a.previous):null;
      const next=typeof a.occurredAt==="string"?new Date(a.occurredAt):null;
      if(typeof a.id!=="string"||!/^\d{1,19}$/.test(a.id)||!previous||!Number.isFinite(previous.getTime())||!["edit","remove"].includes(String(a.operation))||
        (a.operation==="edit"&&(!next||!Number.isFinite(next.getTime())||next.getTime()>Date.now())))return reply({error:"Invalid encounter change."},400);
      const {error}=await server.rpc("celestial_change_encounter",{p_uid:uid,p_encounter_id:a.id,p_previous:a.previous,p_operation:a.operation,p_next:a.operation==="edit"?next!.toISOString():null});
      if(error?.code==="PGRST202")return reply({error:ADMIN_READ_MISSING},503);
      if(error)return reply({error:"Encounter changed or update failed. Refresh to verify."},503);
      try{return reply(await readPlayerDelta(server,uid))}catch{return reply({error:"Encounter change saved, but confirmation failed. Refresh to verify."},503)}
    }
    if(a.type==="star"){
      // The database function validates the active player and locks the
      // category row; no separate player read is necessary.
      const result=await server.rpc("celestial_toggle_star",{p_uid:uid});
      if(result.error){
        if(result.error.code==="PGRST202")return reply({error:"Run staging migration 002_workspace.sql first."},503);
        if(result.error.message==="Player not found")return reply({error:"Player not found."},404);
        return reply({error:"Unable to update star."},503);
      }
      try{return reply(await readStarDelta(server,uid))}
      catch{return reply({error:"Star saved, but confirmation failed. Refresh before repeating the change."},503)}
    }
    let confirmedRecord:Row|undefined;
    if(a.type==="add"){
      if(typeof a.name!=="string"||!a.name.trim()||a.name.length>200||!rel(a.relationship))return reply({error:"Enter a valid name and relationship."},400);
      const result=await server.rpc("celestial_add_player",{p_uid:uid,p_name:a.name.trim(),p_relationship:a.relationship});
      if(result.error)return reply({error:result.error.code==="23505"?"UID already exists.":result.error.code==="PGRST202"?"Run staging migration 002_workspace.sql first.":"Unable to add player."},result.error.code==="23505"?409:503);
    }else{
      if(!["edit","encounter"].includes(String(a.type)))return reply({error:"Unsupported action."},400);
      const player=await server.from("nemesam").select(PLAYER_COLUMNS).eq("uid",uid).is("deleted_at",null).maybeSingle();
      if(player.error)return reply({error:"Unable to verify player."},503);
      if(!player.data)return reply({error:"Player not found."},404);
      const playerId=(player.data as unknown as {id:number|string}).id;
      confirmedRecord=player.data as unknown as Row;
      if(a.type==="edit"){
        if(!a.patch||typeof a.patch!=="object"||Array.isArray(a.patch))return reply({error:"Invalid changes."},400);
        const patch=a.patch as Row;
        const updates:Record<string,string|null>={};
        const existing=player.data as unknown as Row;
        for(const k of fields){
          if(!Object.prototype.hasOwnProperty.call(patch,k))continue;
          const v=patch[k];
          if(typeof v!=="string"||v.length>(k.toLowerCase().includes("note")?20000:500)||
             (k==="gender"&&!["","M","F"].includes(v)&&v!==str(existing.gender))||(k==="tags"&&pipeValues(v).some(isGenderTag))||(k==="name"&&!v.trim())||(k==="relationship"&&!rel(v))||(k==="dob"&&v!==""&&!validDateOnly(v)))return reply({error:"Invalid "+labels[k].toLowerCase()+"."},400);
          const value=k==="name"?v.trim():v;
          if(str(existing[k])===value)continue;
          updates[k]=k==="dob"&&!value?null:value;
        }
        if(Object.keys(updates).length){
          const result=await server.from("nemesam").update(updates).eq("id",playerId).is("deleted_at",null).select(PLAYER_COLUMNS).maybeSingle();
          if(result.error)return reply({error:"Unable to save changes."},503);
          if(!result.data)return reply({error:"Player not found."},404);
          confirmedRecord=result.data as unknown as Row;
        }
      }else if(a.type==="encounter"){
        const date=typeof a.timestamp==="string"?new Date(a.timestamp):null;
        if(a.manual===true&&(!date||!Number.isFinite(date.getTime())||date.getTime()>Date.now()))return reply({error:"Choose a valid past date and time."},400);
        const result=await server.from("encounters").insert({player_id:playerId,source:"manual",...(a.manual===true&&date?{occurred_at:date.toISOString()}:{})});
        if(result.error)return reply({error:"Unable to log encounter."},503);
      }
    }
    // Never scan the whole registry after a write. Read only the affected data.
    // The write may already have committed if this confirmation fails.
    try{return reply(await readPlayerDelta(server,uid,confirmedRecord))}
    catch{return reply({error:"Saved, but confirmation failed. Refresh to verify before repeating the change."},503)}
  }catch{return reply({error:"Staging request failed. Reopen the workspace to verify before retrying."},503)}
}
