// Isolated development model. No Supabase or production credentials are used here.
export const relationships = ["Traveler", "Friend", "New friend", "Co-op friend", "Old friend", "Co-op random", "Random"] as const;
// Legacy and custom relationship values must survive migration unchanged.
export type Relationship = string;
export function relationshipLabel(value:Relationship):string {
  const old:Record<string,string>={"old-friend":"Old friend","new-friend":"New friend","coop-friend":"Co-op friend","coop-random":"Co-op random","random":"Random"};
  const key=value.toLowerCase();
  return Object.prototype.hasOwnProperty.call(old,key)?old[key]:(value||"Unspecified");
}
export function relationshipGroup(value:Relationship):"friend"|"coop"|"traveler"|"other" {
  const normalized=relationshipLabel(value).trim().toLowerCase();
  if(["friend","new friend","old friend"].includes(normalized))return "friend";
  if(normalized==="co-op friend")return "coop";
  if(["traveler","co-op random","random","unspecified"].includes(normalized))return "traveler";
  return "other";
}
export function validDateOnly(value:string):boolean {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith("0000"))return false;
  const date=new Date(value+"T00:00:00Z");
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
export const textValue=(value:unknown):string=>typeof value==="string"?value:"";
export type EditablePlayer = {
  name: string; nickname: string; relationship: Relationship;
  origin: string; gender: string; tags: string; note: string; friendNote: string; privateNote: string;
  gameId: string; dob: string; friend_status: string; file: string;
};
export type EncounterRecord={id:string;occurredAt:string};
export type Player = EditablePlayer & {
  uid: string; firstEncounter: string; encounters: string[]; starred: boolean;
  encounterRecords?:EncounterRecord[];
  // Directory entries intentionally omit note bodies and encounter/history details.
  detailsLoaded?: boolean; lastEncounter?: string; encounterCount?: number; archivedAt?:string;
};
export type Change = { uid: string; name: string; timestamp: string; message: string };
export type Category={id:string;label:string;uids:string[]};
export type CategoryAction=
  | {type:"category-create";id:string;label:string;timestamp:string}
  | {type:"category-rename";id:string;label:string;timestamp:string}
  | {type:"category-delete";id:string;timestamp:string}
  | {type:"category-member";id:string;uid:string;member:boolean;timestamp:string};
export type WorkspaceState = { players: Player[]; history: Change[]; categories: Category[]; activityLoaded?:boolean };
export function encounterRecords(player:Player):EncounterRecord[]{return player.encounterRecords??player.encounters.map((occurredAt,i)=>({id:"local-"+i+"-"+occurredAt,occurredAt}));}
function encounterState(records:EncounterRecord[]){const sorted=[...records].sort((a,b)=>Date.parse(b.occurredAt)-Date.parse(a.occurredAt));const encounters=sorted.map(r=>r.occurredAt);return {encounterRecords:sorted,encounters,firstEncounter:encounters[encounters.length-1]??"",lastEncounter:encounters[0]??"",encounterCount:encounters.length};}
export function latestEncounter(player:Player):string{return player.detailsLoaded===false?player.lastEncounter??"":player.encounters[0]??"";}
export type BatchOperation="archive"|"restore"|"star"|"unstar"|"category-add"|"tag-add"|"tag-toggle"|"relationship"|"relationship-toggle"|"origin"|"gender";
export type BatchAction={type:"batch";uids:string[];operation:BatchOperation;value?:string;timestamp:string};
export function actionTouchesPlayer(a:Action,uid:string){return a.type==="batch"?a.uids.includes(uid):"uid" in a&&a.uid===uid;}
export const pipeValues=(value:string)=>value.split("|").map(v=>v.trim()).filter(Boolean);
// Gender is independent of ordinary tags. Reserve exact M/F and legacy male/female tag tokens.
export const isGenderTag=(value:string)=>/^(?:m|f|male|female)$/i.test(value.trim());
export const genderValue=(value:unknown):string=>value==="M"||value==="F"||value==="both"?value:"";
export type Action = CategoryAction | BatchAction
  | { type: "add"; uid: string; name: string; relationship: Relationship; timestamp: string }
  | { type: "edit"; uid: string; patch: Partial<EditablePlayer>; timestamp: string }
  | { type: "star"; uid: string; timestamp: string }
  | {type:"permanent-delete";uid:string;confirmation:string;archivedAt:string;timestamp:string}
  | { type: "encounter"; uid: string; timestamp: string; manual?: boolean }
  | {type:"encounter-change";uid:string;id:string;timestamp:string;previous:string;operation:"edit"|"remove";occurredAt?:string};
export function blankPlayer(): EditablePlayer {
  return { name: "", nickname: "", relationship: "Traveler", origin: "", gender: "", tags: "", note: "", friendNote: "", privateNote: "", gameId:"", dob:"", friend_status:"", file:"" };
}
const sample = [
  ["880123456", "Aster", "Ast", "Friend", "Co-op", "2023-11-24T19:20:00+05:30", "2026-12-23T20:12:00+05:30", true, "Usually plays in the evening."],
  ["852406118", "Selene", "Luna", "Co-op friend", "Domains", "2024-02-11T18:23:00+05:30", "2026-12-21T18:40:00+05:30", false, "Met while farming artifacts."],
  ["1804123872", "Nyx", "", "Traveler", "Random co-op", "2025-07-18T13:11:00+05:30", "2026-12-18T22:09:00+05:30", false, ""],
  ["861903241", "Lumi", "Lumie", "Friend", "Discord", "2024-04-06T17:09:00+05:30", "2026-12-14T17:31:00+05:30", true, "Often helps with bosses."],
  ["891525708", "Vesper", "", "Old friend", "In-game", "2023-12-25T20:10:00+05:30", "2026-12-11T20:15:00+05:30", false, ""],
  ["807241639", "Mira", "Mirai", "Co-op friend", "Domains", "2025-01-13T19:30:00+05:30", "2026-12-05T19:18:00+05:30", false, ""],
  ["872900451", "Noelle", "", "Traveler", "In-game", "2026-02-14T16:13:00+05:30", "2026-12-01T16:41:00+05:30", false, ""],
  ["816055902", "Iris", "Ri", "Friend", "Co-op", "2024-09-09T20:35:00+05:30", "2026-11-29T18:22:00+05:30", true, ""],
] as const;
export function initialWorkspace(): WorkspaceState {
  return {
    players: sample.map(([uid,name,nickname,relationship,origin,firstEncounter,last,starred,note]) =>
      ({ ...blankPlayer(), uid,name,nickname,relationship,origin,firstEncounter, encounters:[last,firstEncounter],starred,note })),
    history: [{ uid:"880123456",name:"Aster",timestamp:"2026-12-23T20:12:00+05:30",message:"Encounter recorded" }],
    categories: [{id:"sample-coop",label:"Domain runs",uids:["852406118","807241639"]}],
    activityLoaded:true,
  };
}
export const fieldLabels: Record<keyof EditablePlayer, string> = {
  name:"Name",nickname:"Nickname",relationship:"Relationship",origin:"Origin",gender:"Gender",tags:"Tags",note:"Public note",friendNote:"Friends note",privateNote:"Private note",gameId:"In-game name",dob:"Birthday",friend_status:"Friend status",file:"File reference"
};
export const editableFields=Object.keys(fieldLabels) as (keyof EditablePlayer)[];
export function fieldChanges(before:Record<string,unknown>,after:Record<string,unknown>):string[] {
  return editableFields.filter(k=>textValue(before[k])!==textValue(after[k])).map(k=>fieldLabels[k]+" updated: "+(textValue(before[k])||"—")+" → "+(textValue(after[k])||"—"));
}
export function parseCategories(value:unknown):Category[]{
  if(!Array.isArray(value))return [];
  const seen=new Set<string>();
  return value.flatMap((entry:unknown)=>{
    if(!entry||typeof entry!=="object")return [];
    const x=entry as Record<string,unknown>;
    if(typeof x.id!=="string"||!x.id||seen.has(x.id)||typeof x.label!=="string"||!Array.isArray(x.uids))return [];
    seen.add(x.id);
    return [{id:x.id,label:x.label,uids:[...new Set(x.uids.filter((u):u is string=>typeof u==="string"))]}];
  });
}
export function categoryLabelTaken(categories:Category[], label:string, exceptId?:string){
  return categories.some(c=>c.id!==exceptId&&c.label.trim().toLowerCase()===label.trim().toLowerCase());
}
// Shared removal for the demo and confirmed server delta. Never retain profile history or memberships.
export function removePlayer(state:WorkspaceState,uid:string):WorkspaceState{
  return {...state,players:state.players.filter(p=>p.uid!==uid),history:state.history.filter(h=>h.uid!==uid),
    categories:state.categories.map(c=>c.uids.includes(uid)?{...c,uids:c.uids.filter(u=>u!==uid)}:c)};
}
export function reducer(state: WorkspaceState, action: Action): WorkspaceState {
  if(action.type==="permanent-delete"){
    const p=state.players.find(player=>player.uid===action.uid);
    if(!p?.archivedAt||p.archivedAt!==action.archivedAt||action.confirmation!==p.uid||!/^\d{1,32}$/.test(p.uid))return state;
    return removePlayer(state,p.uid);
  }
  if(action.type==="batch"){
    const uids=new Set(action.uids),op=action.operation,value=action.value??"";
    if(!uids.size||uids.size>1000||state.players.filter(p=>uids.has(p.uid)&&(op==="restore"?!!p.archivedAt:!p.archivedAt)).length!==uids.size)return state;
    if(op==="category-add"){
      if(!state.categories.some(c=>c.id===value))return state;
      return {...state,categories:state.categories.map(c=>c.id===value?{...c,uids:[...new Set([...c.uids,...uids])]}:c)};
    }
    const changes:Change[]=[];
    const players=state.players.map(p=>{
      if(!uids.has(p.uid))return p;
      let next=p;
      if(op==="archive"||op==="restore")next={...p,archivedAt:op==="archive"?action.timestamp:""};
      else if(op==="star"||op==="unstar")next={...p,starred:op==="star"};
      else if(op==="tag-add"||op==="tag-toggle"){
        if(isGenderTag(value))return p;
        const has=pipeValues(p.tags).includes(value);
        if(has&&op==="tag-add")return p;
        next={...p,tags:has?p.tags.split("|").filter(t=>t.trim()!==value).join("|"):[p.tags,value].filter(Boolean).join("|")};
      }else if(op==="relationship"||op==="relationship-toggle")next={...p,relationship:op==="relationship-toggle"&&p.relationship===value?"":value};
      else if(op==="origin")next={...p,origin:value};
      else if(op==="gender"&&["M","F","clear"].includes(value))next={...p,gender:value==="clear"?"":value};
      const messages=op==="archive"?["Player archived"]:op==="restore"?["Player restored"]:fieldChanges(p,next);
      changes.push(...messages.map(message=>({uid:p.uid,name:p.name,timestamp:action.timestamp,message})));
      return next;
    });
    return {...state,players,history:[...changes,...state.history]};
  }
  if(action.type==="category-create"||action.type==="category-rename"){
    const label=action.label.trim();
    if(!label||label.length>80||categoryLabelTaken(state.categories,label,action.type==="category-rename"?action.id:undefined))return state;
    const exists=state.categories.some(c=>c.id===action.id);
    if(action.type==="category-create")return exists?state:{...state,categories:[...state.categories,{id:action.id,label,uids:[]}]};
    return !exists?state:{...state,categories:state.categories.map(c=>c.id===action.id?{...c,label}:c)};
  }
  if(action.type==="category-delete")return {...state,categories:state.categories.filter(c=>c.id!==action.id)};
  if(action.type==="category-member"){
    if(action.member&&!state.players.some(p=>p.uid===action.uid))return state;
    return {...state,categories:state.categories.map(c=>c.id===action.id?{...c,uids:action.member?[...new Set([...c.uids,action.uid])]:c.uids.filter(uid=>uid!==action.uid)}:c)};
  }
  if (action.type === "add") {
    if (state.players.some(p => p.uid === action.uid) || !/^\d+$/.test(action.uid) || !action.name.trim()) return state;
    const player: Player = { ...blankPlayer(), uid:action.uid,name:action.name.trim(),relationship:action.relationship,
      ...encounterState([{id:"local-add-"+action.timestamp,occurredAt:action.timestamp}]),starred:false };
    return { ...state,players:[player,...state.players], history:[{uid:player.uid,name:player.name,timestamp:action.timestamp,message:"Player added"},...state.history] };
  }
  const old = state.players.find(p => p.uid === action.uid);
  if (!old || old.archivedAt) return state;
  let player = old;
  let messages: string[] = [];
  if (action.type === "star") {
    player = {...old, starred:!old.starred};
    messages = [player.starred ? "Player starred" : "Player unstarred"];
  } else if (action.type === "encounter") {
    if(old.detailsLoaded===false)return state;
    const records=encounterRecords(old);
    let id="local-"+action.timestamp;while(records.some(r=>r.id===id))id+="-";
    player={...old,...encounterState([{id,occurredAt:action.timestamp},...records])};
    messages = ["Encounter recorded"];
  } else if(action.type==="encounter-change"){
    if(old.detailsLoaded===false)return state;
    const records=encounterRecords(old);
    const record=records.find(r=>r.id===action.id);
    if(!record||Date.parse(record.occurredAt)!==Date.parse(action.previous))return state;
    const label=(value:string)=>formatDate(value)+" "+formatTime(value)+" IST";
    if(action.operation==="edit"){
      const date=action.occurredAt;
      if(!date||!Number.isFinite(Date.parse(date))||Date.parse(date)>Date.now()||Date.parse(date)===Date.parse(record.occurredAt))return state;
      player={...old,...encounterState(records.map(r=>r.id===action.id?{...r,occurredAt:date}:r))};
      messages=["Encounter edited: "+label(record.occurredAt)+" → "+label(date)];
    }else if(action.operation==="remove"){
      player={...old,...encounterState(records.filter(r=>r.id!==action.id))};
      messages=["Encounter removed: "+label(record.occurredAt)];
    }else return state;
  } else if (action.type === "edit") {
    if(old.detailsLoaded===false)return state;
    const patch = {...action.patch};
    if (patch.name !== undefined && !patch.name.trim()) return state;
    if (patch.gender !== undefined && !["","M","F"].includes(patch.gender) && patch.gender!==old.gender) return state;
    if (patch.tags !== undefined && pipeValues(patch.tags).some(isGenderTag)) return state;
    const changed = (Object.keys(patch) as (keyof EditablePlayer)[]).filter(k => patch[k] !== undefined && patch[k] !== old[k]);
    if (!changed.length) return state;
    player = {...old,...patch};
    messages = fieldChanges(old,player);
  }
  const changes = messages.map(message => ({uid:old.uid,name:player.name,timestamp:action.timestamp,message}));
  return {...state,players:state.players.map(p=>p.uid===old.uid?player:p), history:[...changes,...state.history]};
}
const dateFormat=new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Kolkata"});
const timeFormat=new Intl.DateTimeFormat("en-GB",{hour:"2-digit",minute:"2-digit",timeZone:"Asia/Kolkata"});
const anniversaryFormat=new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"long",timeZone:"Asia/Kolkata"});
export function formatDate(s:string) {
  if (!s || !Number.isFinite(Date.parse(s))) return "Unknown";
  return dateFormat.format(new Date(s));
}
export function formatTime(s:string) {
  if (!s || !Number.isFinite(Date.parse(s))) return "Unknown";
  return timeFormat.format(new Date(s));
}
export function anniversary(s:string) {
  if (!s || !Number.isFinite(Date.parse(s))) return "Unknown";
  return anniversaryFormat.format(new Date(s));
}
