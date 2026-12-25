"use client";

import { useEffect, useMemo, useState, useRef, useId, useSyncExternalStore, type FormEvent } from "react";
import { Sparkles, UsersRound, Star, History, Search, Sun, Moon, Plus, CalendarPlus, ChevronLeft, ChevronRight, ArrowLeft, Check, X, CalendarDays, LogOut, Pencil, Copy, Folder, RefreshCw } from "lucide-react";
import { initialWorkspace, reducer, latestEncounter, relationships, relationshipGroup, relationshipLabel, editableFields, validDateOnly, formatDate, formatTime, anniversary, type Player, type Change, type EditablePlayer, type Relationship, type WorkspaceState, type Action, type Category, type CategoryAction } from "@/lib/workspace/model";
import styles from "./workspace.module.css";
import { useWorkspaceTheme } from "./useWorkspaceTheme";
import ProfileResize from "./ProfileResize";
import { CategoryManager, CategoryMembership } from "./Categories";
import { BackgroundSaveQueue } from "@/lib/workspace/saveQueue";
import { mergeWorkspaceDelta, type WorkspaceDelta } from "@/lib/workspace/delta";
import { copyText, nextPlayerIndex } from "./interactions";

type View = "players" | "starred" | "categories" | "activity" | "lookup";
type Tab = "info" | "notes" | "encounters" | "history";
type Filter = "all" | "friend" | "coop" | "traveler";
const perPage = 6;
const now = () => new Date().toISOString();

function Badge({relationship}:{relationship:Relationship}) {
  const label=relationshipLabel(relationship),group=relationshipGroup(relationship);
  return <span title={label} className={styles.badge+" "+(label.toLowerCase()==="old friend"?styles.old:group==="friend"?styles.friend:group==="coop"?styles.coop:"")}>{label}</span>;
}
function Avatar({name,large=false}:{name:string;large?:boolean}) {
  return <span className={styles.avatar + (large?" "+styles.large:"")}>{name.slice(0,2).toUpperCase()}</span>;
}
function UIDCopy({uid,onCopy,className=""}:{uid:string;onCopy:(uid:string)=>void;className?:string}) {
  return <button type="button" className={styles.uidCopy+" "+className} aria-label={"Copy UID "+uid} title={"Copy UID "+uid} onClick={()=>onCopy(uid)}><code>{uid}</code><Copy size={12} aria-hidden="true"/></button>;
}
function Pager({total,page,setPage,pageSize=perPage}:{total:number;page:number;setPage:(v:number)=>void;pageSize?:number}) {
  const pages=Math.max(1,Math.ceil(total/pageSize)); const current=Math.min(page,pages-1);
  return <div className={styles.pager}><span>{total?current*pageSize+1:0}–{Math.min((current+1)*pageSize,total)} of {total}</span><div className={styles.actions}><button type="button" aria-label="Previous page" disabled={current===0} onClick={()=>setPage(current-1)}><ChevronLeft size={16}/></button><span>{current+1} / {pages}</span><button type="button" aria-label="Next page" disabled={current>=pages-1} onClick={()=>setPage(current+1)}><ChevronRight size={16}/></button></div></div>;
}
function Field({label,value,onChange,full=false,multiline=false,type="text"}:{label:string;value:string;onChange:(v:string)=>void;full?:boolean;multiline?:boolean;type?:"text"|"date"}) {
  return <label className={styles.field+(full?" "+styles.full:"")}><span>{label}</span>{multiline?<textarea value={value} onChange={e=>onChange(e.target.value)}/>:<input type={type} value={value} onChange={e=>onChange(e.target.value)}/>}</label>;
}
function RelationshipField({value,onChange}:{value:string;onChange:(v:string)=>void}){
  const id=useId();
  return <label className={styles.field}><span>Relationship</span><input list={id} value={value} onChange={e=>onChange(e.target.value)} placeholder="Choose or type"/><datalist id={id}>{relationships.map(r=><option key={r} value={r}/>)}</datalist></label>;
}
const noteKeys=["note","friendNote","privateNote"] as const;
const infoKeys=editableFields.filter(k=>!(noteKeys as readonly string[]).includes(k));
function EventList({items,encounters=false}:{items:{timestamp:string;message:string}[];encounters?:boolean}) {
  const [page,setPage]=useState(0);
  const current=Math.min(page,Math.max(0,Math.ceil(items.length/perPage)-1));
  return <>{items.length===0?<p className={styles.empty}>No entries yet.</p>:items.slice(current*perPage,(current+1)*perPage).map((h,i)=><div className={styles.event} key={h.timestamp+"-"+i}><span className={styles.eventIcon}>{encounters?<CalendarDays size={15}/>:<History size={15}/>}</span><div><b>{h.message}</b><small>{formatDate(h.timestamp)} · {formatTime(h.timestamp)} IST</small></div></div>)}{items.length>perPage&&<Pager total={items.length} page={current} setPage={setPage}/>}</>;
}
function Profile({player,history,onSave,onStar,onEncounter,onBack,onCopy,categories,onCategoryAction,busy,pendingSave}:{player:Player;history:Change[];categories:Category[];onCategoryAction:(action:CategoryAction)=>Promise<boolean>;busy:boolean;pendingSave:boolean;onCopy:(uid:string)=>void;onSave:(patch:Partial<EditablePlayer>)=>Promise<boolean>;onStar:()=>void;onEncounter:(timestamp?:string)=>void;onBack:()=>void}) {
  const [tab,setTab]=useState<Tab>("info");
  const [editing,setEditing]=useState(false);
  const [draft,setDraft]=useState<EditablePlayer>(player);
  const [error,setError]=useState("");
  const [manualTime,setManualTime]=useState("");
  const manualEncounter=()=>{const date=new Date(manualTime);if(!manualTime||!Number.isFinite(date.getTime())||date.getTime()>Date.now()){setError("Choose a valid past date and time.");return;}setError("");onEncounter(date.toISOString());};
  const change=(key:keyof EditablePlayer,value:string)=>setDraft(d=>({...d,[key]:value}));
  const notesDirty=noteKeys.some(k=>draft[k]!==player[k]);
  const infoDirty=infoKeys.some(k=>draft[k]!==player[k]);
  const resetInfo=()=>setDraft(d=>({...player,note:d.note,friendNote:d.friendNote,privateNote:d.privateNote}));
  const save=async(event:FormEvent)=>{
    event.preventDefault();
    if(tab==="info"&&draft.name!==player.name&&!draft.name.trim()){setError("Name is required.");return;}
    if(tab==="info"&&draft.dob!==player.dob&&draft.dob&&!validDateOnly(draft.dob)){setError("Enter a valid birthday.");return;}
    const keys=tab==="notes"?noteKeys:infoKeys;
    const patch=Object.fromEntries(keys.filter(k=>draft[k]!==player[k]).map(k=>[k,k==="name"?draft[k].trim():draft[k]])) as Partial<EditablePlayer>;
    if(!Object.keys(patch).length)return;
    setError("");
    const saved=await onSave(patch);
    if(saved&&tab==="info")setEditing(false);
  };
  const tabs: [Tab,string][]=[["info","Overview"],["notes","Notes"],["encounters","Encounters"],["history","History"]];
  return <section className={styles.profile}>
    <button type="button" className={styles.back} onClick={onBack}><ArrowLeft size={16}/> Players</button>
    <div className={styles.profileHead}><Avatar name={player.name} large/><div className={styles.profileIdentity}><h2>{player.name}</h2><div className={styles.meta}><UIDCopy uid={player.uid} onCopy={onCopy}/><Badge relationship={player.relationship}/></div></div><button type="button" aria-label={player.starred?"Unstar player":"Star player"} className={styles.star+(player.starred?" "+styles.starred:"")} onClick={onStar}><Star size={18}/></button></div>
    <div className={styles.actions}><button type="button" className={styles.primary} onClick={()=>{onEncounter();setTab("encounters")}}><CalendarPlus size={16}/> Log encounter</button><button type="button" className={styles.secondary} onClick={()=>setTab("encounters")}><CalendarDays size={15}/> {player.encounters.length}</button></div>
    <div className={styles.tabs} role="tablist" aria-label="Player details">{tabs.map(([id,label])=><button type="button" role="tab" aria-selected={tab===id} className={tab===id?styles.activeTab:""} onClick={()=>setTab(id)} key={id}>{label}{id==="notes"&&notesDirty?" •":""}</button>)}</div>
    {tab==="info"&&<><div className={styles.stats}><div><small>First met</small><b>{formatDate(player.firstEncounter)}</b></div><div><small>Last encounter</small><b>{formatDate(player.encounters[0])}</b></div></div>
    <div className={styles.sectionHead}><h3>Player details</h3>{!editing&&<button type="button" className={styles.textAction} onClick={()=>{resetInfo();setEditing(true)}}><Pencil size={14}/> Edit</button>}</div>
    {editing?<form onSubmit={save}><div className={styles.fields}><Field label="Name" value={draft.name} onChange={v=>change("name",v)}/><Field label="Nickname" value={draft.nickname} onChange={v=>change("nickname",v)}/><RelationshipField value={draft.relationship} onChange={v=>change("relationship",v)}/><Field label="Origin" value={draft.origin} onChange={v=>change("origin",v)}/><Field label="In-game name" value={draft.gameId} onChange={v=>change("gameId",v)}/><Field label="Birthday" type="date" value={draft.dob} onChange={v=>change("dob",v)}/><Field label="Friend status" value={draft.friend_status} onChange={v=>change("friend_status",v)}/><Field label="Tags" value={draft.tags} onChange={v=>change("tags",v)}/><Field label="Original file reference" value={draft.file} onChange={v=>change("file",v)} full/></div><div className={styles.save}><button type="button" className={styles.secondary} onClick={()=>{resetInfo();setEditing(false);setError("")}}>Cancel</button><button className={styles.primary} type="submit" disabled={!infoDirty}><Check size={15}/> Save changes</button></div></form>:<><dl className={styles.detailGrid}><div><dt>Nickname</dt><dd>{player.nickname||"—"}</dd></div><div><dt>Origin</dt><dd>{player.origin||"—"}</dd></div><div><dt>Relationship</dt><dd>{relationshipLabel(player.relationship)}</dd></div><div><dt>Tags</dt><dd>{player.tags||"—"}</dd></div>{player.gameId&&<div><dt>In-game name</dt><dd>{player.gameId}</dd></div>}{player.dob&&<div><dt>Birthday</dt><dd>{formatDate(player.dob)}</dd></div>}{player.friend_status&&<div><dt>Friend status</dt><dd>{player.friend_status}</dd></div>}{player.file&&<div className={styles.wideDetail}><dt>Original file reference</dt><dd>{player.file}</dd></div>}</dl>
    {categories.length>0&&<CategoryMembership categories={categories} uid={player.uid} onAction={onCategoryAction} busy={busy}/>}
    <section className={styles.summarySection}><div className={styles.sectionHead}><h3>Notes</h3><button type="button" className={styles.textAction} onClick={()=>setTab("notes")}>Open notes <ChevronRight size={14}/></button></div><p className={styles.notePreview}>{player.note||"No public note."}</p></section>
    <section className={styles.summarySection}><div className={styles.sectionHead}><h3>Recent encounters</h3><button type="button" className={styles.textAction} onClick={()=>setTab("encounters")}>View all <ChevronRight size={14}/></button></div>{player.encounters.length?player.encounters.slice(0,2).map((timestamp,i)=><div className={styles.recentEncounter} key={timestamp+"-"+i}><CalendarDays size={15}/><span>{formatDate(timestamp)}</span><small>{formatTime(timestamp)} IST</small></div>):<p className={styles.notePreview}>No encounters recorded.</p>}</section></>}
    </>}
    {tab==="notes"&&<form onSubmit={save}><div className={styles.fields}><Field label="Public note" value={draft.note} onChange={v=>change("note",v)} full multiline/><Field label="Friends note" value={draft.friendNote} onChange={v=>change("friendNote",v)} full multiline/><Field label="Private note" value={draft.privateNote} onChange={v=>change("privateNote",v)} full multiline/></div><div className={styles.save}><span className={styles.dirtyStatus} role="status">{notesDirty?"Unsaved changes":busy?"Save paused":pendingSave?"Saving in background…":"Saved"}</span><button className={styles.primary} type="submit" disabled={!notesDirty}><Check size={15}/> Save notes</button></div></form>}
    {tab==="encounters"&&<><div className={styles.stats}><div><small>Encounters</small><b>{player.encounters.length}</b></div><div><small>Anniversary</small><b>{anniversary(player.firstEncounter)}</b></div></div><div className={styles.manualEncounter}><label className={styles.field}><span>Past encounter (device local time)</span><input type="datetime-local" value={manualTime} onChange={e=>setManualTime(e.target.value)}/></label><button type="button" className={styles.secondary} disabled={!manualTime} onClick={manualEncounter}><CalendarPlus size={15}/> Log past encounter</button></div><EventList key="encounters" encounters items={player.encounters.map((timestamp,i)=>({timestamp,message:i===player.encounters.length-1?"First encounter":"Encounter recorded"}))}/></>}
    {tab==="history"&&<EventList key="history" items={history}/>}
    {error&&<p role="alert" className={styles.error}>{error}</p>}
  </section>
}

function AddPlayer({players,onAdd,onClose,onSelect}:{players:Player[];onAdd:(uid:string,name:string,relationship:Relationship)=>void;onClose:()=>void;onSelect:(uid:string)=>void}) {
  const [uid,setUid]=useState("");const [name,setName]=useState("");const [rel,setRel]=useState<Relationship>("Traveler");const [error,setError]=useState("");
  const submit=(event:FormEvent)=>{event.preventDefault();if(!/^\d+$/.test(uid.trim())||!name.trim()){setError("Enter a numeric UID and a name.");return;}if(players.some(p=>p.uid===uid.trim())){setError("UID already exists.");return;}onAdd(uid.trim(),name.trim(),rel);};
  return <div className={styles.overlay} onClick={e=>{if(e.target===e.currentTarget)onClose()}}><section className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className={styles.modalHead}><h2 id="modal-title">Add player</h2><button type="button" className={styles.icon} aria-label="Close" onClick={onClose}><X size={18}/></button></div><form onSubmit={submit}><div className={styles.fields}><label className={styles.field+" "+styles.full}><span>UID</span><input autoFocus inputMode="numeric" required value={uid} onChange={e=>{setUid(e.target.value.replace(/\D/g,""));setError("")}} placeholder="880123456"/></label><Field label="Name" value={name} onChange={setName} full/><label className={styles.field+" "+styles.full}><span>Relationship</span><select value={rel} onChange={e=>setRel(e.target.value as Relationship)}>{relationships.map(r=><option key={r}>{r}</option>)}</select></label></div><p className={styles.muted}>First encounter uses the current date and time.</p>{error&&<p className={styles.error} role="alert">{error} {players.some(p=>p.uid===uid)&&<button type="button" className={styles.secondary} onClick={()=>onSelect(uid)}>Open profile</button>}</p>}<div className={styles.save}><button type="button" className={styles.secondary} onClick={onClose}>Cancel</button><button type="submit" className={styles.primary}><Plus size={16}/> Add player</button></div></form></section></div>;
}

type LiveWorkspace = { initial: WorkspaceState; mutate: (action: Action) => Promise<WorkspaceDelta>; reload: () => Promise<WorkspaceState>; loadPlayer:(uid:string)=>Promise<WorkspaceDelta>; loadActivity:()=>Promise<WorkspaceDelta>; searchNotes:(query:string)=>Promise<string[]>; signOut: () => void };
export default function Workspace({live}: {live?: LiveWorkspace} = {}) {
  const [queue]=useState(()=>new BackgroundSaveQueue<WorkspaceState,Action,WorkspaceDelta>(live?.initial??initialWorkspace(),(state:WorkspaceState,action:Action)=>{
    const next=reducer(state,action);
    // Live starring is persisted in categories, not in player-history snapshots.
    return live&&action.type==="star"&&next!==state?{...next,history:state.history}:next;
  },live?{mutate:live.mutate,merge:mergeWorkspaceDelta,reload:live.reload}:undefined));
  const save=useSyncExternalStore(queue.subscribe,queue.getSnapshot,queue.getSnapshot);
  const state=save.visible;
  const saving=save.pending.length>0&&!save.problem;
  const blocked=!!save.problem;
  const workspaceRef=useRef<HTMLDivElement|null>(null);
  const keyboardFocus=useRef(false);
  const [failure,setFailure]=useState("");
  const [syncing,setSyncing]=useState(false);
  async function syncRegistry(){
    if(syncing||saving||blocked)return;
    setSyncing(true);setFailure("");
    try{if(await queue.sync())setToast("Registry refreshed");else setToast("Refresh skipped while saving");}
    catch(error){setFailure(error instanceof Error?error.message:"Unable to refresh registry.");}
    finally{setSyncing(false);}
  }
  async function apply(action:Action, message:string) {
    if(blocked)return false;
    setFailure("");
    const accepted=queue.enqueue(action,message);
    if(!accepted){setFailure("No changes were queued. Check the current record.");return false;}
    if(!live)setToast(message);
    return true;
  }
  useEffect(()=>{
    if(!live)return;
    function leave(event:BeforeUnloadEvent){const current=queue.getSnapshot();if(current.pending.length||current.problem){event.preventDefault();event.returnValue="";}}
    window.addEventListener("beforeunload",leave);
    return()=>window.removeEventListener("beforeunload",leave);
  },[live,queue]);
  const [view,setView]=useState<View>("players");const [theme,toggleTheme]=useWorkspaceTheme();
  const [selected,setSelected]=useState(live?.initial.players[0]?.uid ?? (live?"":"880123456"));const [mobileProfile,setMobileProfile]=useState(false);
  const [categoryFilter,setCategoryFilter]=useState("");
  const [query,setQuery]=useState("");const [filter,setFilter]=useState<Filter>("all");const [sort,setSort]=useState("recent");const [page,setPage]=useState(0);
  const [pageSize,setPageSize]=useState(12);const [narrow,setNarrow]=useState(false);
  useEffect(()=>{const resize=()=>{setNarrow(window.innerWidth<=780);setPageSize(window.innerWidth<=780?8:Math.max(8,Math.min(18,Math.floor((window.innerHeight-240)/43))))};resize();window.addEventListener("resize",resize,{passive:true});return()=>window.removeEventListener("resize",resize)},[]);
  const [adding,setAdding]=useState(false);const [toast,setToast]=useState("");const [lookup,setLookup]=useState("");
  async function copyUid(uid:string){try{await copyText(uid);setFailure("");setToast("UID copied");}catch{setFailure("Clipboard unavailable. Copy the UID manually.");}}
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();if(!blocked)setAdding(true)}if(e.key==="Escape")setAdding(false)};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);},[blocked]);
  useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(""),2400);return()=>clearTimeout(timer)},[toast]);
  const activeCategory=state.categories.find(c=>c.id===categoryFilter);
  const base=useMemo(()=>{const members=activeCategory?new Set(activeCategory.uids):null;return state.players.filter(p=>(view!=="starred"||p.starred)&&(!members||members.has(p.uid)))},[state.players,view,activeCategory]);
  const normalizedQuery=query.trim().toLowerCase();
  const [noteSearch,setNoteSearch]=useState<{query:string;uids:Set<string>;error?:boolean}>({query:"",uids:new Set()});
  const searchNotes=live?.searchNotes;
  useEffect(()=>{
    if(!searchNotes||!normalizedQuery||normalizedQuery.length>300||!["players","starred"].includes(view))return;
    let active=true;
    const timer=setTimeout(()=>{void searchNotes(normalizedQuery).then(uids=>{
      if(active)setNoteSearch({query:normalizedQuery,uids:new Set(uids)});
    }).catch(()=>{if(active)setNoteSearch({query:normalizedQuery,uids:new Set(),error:true})});},300);
    return()=>{active=false;clearTimeout(timer)};
  },[searchNotes,normalizedQuery,view,save.confirmed.players]);
  const noteSearchPending=!!searchNotes&&!!normalizedQuery&&normalizedQuery.length<=300&&noteSearch.query!==normalizedQuery;
  const display=useMemo(()=>{const q=query.toLowerCase().trim();return base.filter(p=>(!q||[p.uid,p.name,p.nickname,p.tags,p.origin,p.note,p.gameId,p.friend_status,p.file,p.relationship,relationshipLabel(p.relationship)].some(v=>v.toLowerCase().includes(q))||(p.detailsLoaded===false&&noteSearch.query===q&&noteSearch.uids.has(p.uid)))&&(filter==="all"||relationshipGroup(p.relationship)===filter)).sort((a,b)=>sort==="name"?a.name.localeCompare(b.name):sort==="first"?(Date.parse(a.firstEncounter)||Infinity)-(Date.parse(b.firstEncounter)||Infinity):(Date.parse(latestEncounter(b))||0)-(Date.parse(latestEncounter(a))||0));},[base,query,filter,sort,noteSearch]);
  const current=Math.min(page,Math.max(0,Math.ceil(display.length/pageSize)-1));
  const player=state.players.find(p=>p.uid===selected);
  const playerHistory=useMemo(()=>state.history.filter(h=>h.uid===selected),[state.history,selected]);
  useEffect(()=>{
    function arrow(event:KeyboardEvent){
      if(adding||!["players","starred"].includes(view)||!display.length||
        event.defaultPrevented||event.isComposing||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||
        (event.key!=="ArrowUp"&&event.key!=="ArrowDown"))return;
      if(event.target instanceof HTMLElement&&event.target.closest("input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=tab],[role=separator],[role=dialog]"))return;
      const index=display.findIndex(p=>p.uid===selected);
      const next=nextPlayerIndex(display.length,index,event.key==="ArrowDown"?1:-1,current,pageSize);
      event.preventDefault();
      if(next===index)return;
      keyboardFocus.current=true;
      setSelected(display[next].uid);
      setPage(Math.floor(next/pageSize));
      setMobileProfile(true);
    }
    window.addEventListener("keydown",arrow);
    return()=>window.removeEventListener("keydown",arrow);
  },[adding,view,display,selected,current,pageSize]);
  useEffect(()=>{
    if(!keyboardFocus.current)return;
    keyboardFocus.current=false;
    const button=workspaceRef.current?.querySelector<HTMLButtonElement>('button[data-player-uid="'+CSS.escape(selected)+'"]');
    if(button?.getClientRects().length){button.focus({preventScroll:true});button.scrollIntoView({block:"nearest",inline:"nearest"});}
  },[selected,current]);
  const select=(uid:string)=>{setSelected(uid);setMobileProfile(true);setAdding(false);if(view!=="players"&&view!=="starred"){setView("players");setCategoryFilter("")}};
  const navigate=(next:View)=>{setView(next);setCategoryFilter("");setQuery("");setFilter("all");setPage(0);setMobileProfile(false);if(next==="starred"&&!player?.starred)setSelected(state.players.find(p=>p.starred)?.uid||"")};
  const star=(uid:string)=>{void apply({type:"star",uid,timestamp:now()},"Star updated")};
  function filterCategory(id:string){
    setCategoryFilter(id);setPage(0);setMobileProfile(false);
    const category=state.categories.find(c=>c.id===id);
    if(category){
      const uids=new Set(category.uids);
      if(!uids.has(selected))setSelected(state.players.find(p=>uids.has(p.uid)&&(view!=="starred"||p.starred))?.uid??"");
    }else if(!selected)setSelected(state.players.find(p=>view!=="starred"||p.starred)?.uid??"");
  }
  function openCategory(id:string){
    setView("players");setQuery("");setFilter("all");
    setCategoryFilter(id);setPage(0);setMobileProfile(false);
    const members=new Set(state.categories.find(c=>c.id===id)?.uids??[]);
    setSelected(state.players.find(p=>members.has(p.uid))?.uid??"");
  }
  async function categoryAction(action:CategoryAction){
    const message=action.type==="category-create"?"Category created":action.type==="category-rename"?"Category renamed":action.type==="category-delete"?"Category deleted":action.member?"Added to category":"Removed from category";
    const saved=await apply(action,message);
    if(saved&&action.type==="category-delete"&&categoryFilter===action.id)setCategoryFilter("");
    return saved;
  }
  const lookupPlayer=state.players.find(p=>p.uid===lookup);
  const target=view==="lookup"?lookupPlayer:["players","starred"].includes(view)?player:undefined;
  const targetUid=target?.detailsLoaded===false?target.uid:null;
  const confirmedTarget=save.confirmed.players.find(p=>p.uid===targetUid);
  const targetBusy=save.pending.some(item=>"uid" in item.action&&item.action.uid===targetUid);
  const [profileError,setProfileError]=useState<{uid:string;message:string}|null>(null);
  const [retryProfile,setRetryProfile]=useState(0);
  const loadPlayer=live?.loadPlayer;
  useEffect(()=>{
    if(!targetUid||!loadPlayer||targetBusy||save.problem?.refreshing)return;
    if(view!=="lookup"&&(narrow||window.innerWidth<=780)&&!mobileProfile)return;
    let active=true;
    setProfileError(null);
    void queue.hydrate(()=>loadPlayer(targetUid),a=>"uid" in a&&a.uid===targetUid,
      (before,after)=>before.players.find(p=>p.uid===targetUid)===after.players.find(p=>p.uid===targetUid))
      .catch(error=>{if(active)setProfileError({uid:targetUid,message:error instanceof Error?error.message:"Unable to load profile."})});
    return()=>{active=false};
  },[queue,loadPlayer,targetUid,confirmedTarget,targetBusy,save.problem?.refreshing,view,mobileProfile,narrow,retryProfile]);
  const [activityError,setActivityError]=useState("");
  const [retryActivity,setRetryActivity]=useState(0);
  const loadActivity=live?.loadActivity;
  useEffect(()=>{
    if(view!=="activity"||!loadActivity||state.activityLoaded!==false||save.pending.length||save.problem?.refreshing)return;
    let active=true;
    setActivityError("");
    void queue.hydrate(loadActivity,()=>true,(before,after)=>before===after).catch(error=>{
      if(active)setActivityError(error instanceof Error?error.message:"Unable to load activity.");
    });
    return()=>{active=false};
  },[queue,view,loadActivity,state.activityLoaded,save.confirmed,save.pending.length,save.problem?.refreshing,retryActivity]);
  const profileLoading=(uid:string)=><div className={styles.empty} role="status">{profileError?.uid===uid?<><p>{profileError.message}</p><button type="button" className={styles.secondary} onClick={()=>setRetryProfile(n=>n+1)}>Retry profile</button></>:<p>Loading profile…</p>}</div>;
  const navs=[{id:"players" as const,label:"Players",Icon:UsersRound},{id:"starred" as const,label:"Starred",Icon:Star},{id:"categories" as const,label:"Categories",Icon:Folder},{id:"activity" as const,label:"Activity",Icon:History},{id:"lookup" as const,label:"Lookup",Icon:Search}];
  const tabs:[Filter,string,number][]=[["all","All",base.length],["friend","Friends",base.filter(p=>relationshipGroup(p.relationship)==="friend").length],["coop","Co-op",base.filter(p=>relationshipGroup(p.relationship)==="coop").length],["traveler","Travelers",base.filter(p=>relationshipGroup(p.relationship)==="traveler").length]];
  return <div className={styles.root+" "+styles.appRoot} data-theme={theme}><div className={styles.shell}><nav className={styles.rail} aria-label="Archive navigation"><div className={styles.navBrand}><div className={styles.logo}><Sparkles size={20}/></div><b>Celestial</b></div>{navs.map(({id,label,Icon})=><button key={id} type="button" aria-current={view===id?"page":undefined} className={view===id?styles.activeNav:""} onClick={()=>navigate(id)}><Icon size={20}/><span>{label}</span></button>)}<span className={styles.spacer}/><button type="button" className={styles.railTheme} onClick={toggleTheme} aria-label="Switch appearance">{theme==="dark"?<Sun size={20}/>:<Moon size={20}/>}<span>Theme</span></button></nav>
    <main className={styles.main}><header className={styles.top}><div className={styles.brand}><h1>{navs.find(n=>n.id===view)?.label}</h1><span>Admin workspace</span></div><div className={styles.actions}><span className={styles.demo}>{live?"Staging · live data":"Development · sample data"}</span>{live&&<button type="button" className={styles.icon} disabled={saving||blocked} onClick={live.signOut} aria-label="Sign out" title="Sign out"><LogOut size={17}/></button>}<button type="button" className={styles.icon+" "+styles.mobileTheme} onClick={toggleTheme} aria-label="Switch appearance">{theme==="dark"?<Sun size={18}/>:<Moon size={18}/>}</button><button type="button" className={styles.primary} disabled={blocked} onClick={()=>setAdding(true)}><Plus size={17}/> Add player <kbd>Ctrl K</kbd></button></div></header>
    {save.problem&&<section className={styles.saveProblem} role="alert">
      <div><b>Background saving paused</b><p>Could not confirm “{save.problem.failed.description}”. {save.problem.message}</p><p>{save.problem.refreshing?"Checking the database…":save.problem.refreshed?"Showing confirmed database data. Check the failed change before repeating it.":"Unable to confirm database state. "+(save.problem.refreshError??"")}</p>{save.pending.length>0&&<p>{save.pending.length} later {save.pending.length===1?"change is":"changes are"} waiting, not yet sent.</p>}</div>
      <div className={styles.actions}>{save.problem.refreshed?<><button type="button" className={styles.primary} onClick={queue.resume}>{save.pending.length?"Continue queued saves":"Continue"}</button>{save.pending.length>0&&<button type="button" className={styles.secondary} onClick={queue.discard}>Discard waiting changes</button>}</>:<><button type="button" className={styles.primary} disabled={save.problem.refreshing} onClick={()=>void queue.refresh()}>Check database again</button>{live&&!save.problem.refreshing&&<button type="button" className={styles.secondary} onClick={()=>{if(window.confirm("Discard waiting changes and sign out? The failed request may already have been saved.")){queue.abandon();live.signOut()}}}>Discard and sign out</button>}</>}</div>
    </section>}
    {(view==="players"||view==="starred")&&<div ref={workspaceRef} className={styles.workspace+(mobileProfile?" "+styles.showProfile:"")}><section className={styles.registry} aria-keyshortcuts="ArrowUp ArrowDown"><div className={styles.tools}><label className={styles.search}><Search size={16}/><input aria-label="Search players" placeholder="Search name, UID, tags…" value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/></label>{state.categories.length>0&&<select className={styles.categorySelect} aria-label="Filter by category" value={activeCategory?.id??""} onChange={e=>filterCategory(e.target.value)}><option value="">All categories</option>{state.categories.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select>}<select aria-label="Sort players" value={sort} onChange={e=>{setSort(e.target.value);setPage(0)}}><option value="recent">Last seen</option><option value="name">Name A–Z</option><option value="first">First met</option></select></div><div className={styles.filterLine}><div className={styles.filters}>{tabs.map(([id,label,count])=><button key={id} type="button" aria-pressed={id===filter} className={id===filter?styles.activeFilter:""} onClick={()=>{setFilter(id);setPage(0)}}>{label} <small>{count}</small></button>)}</div><span className={styles.registryCount}>{display.length.toLocaleString("en-IN")} results{noteSearchPending?" · Searching notes…":normalizedQuery&&(normalizedQuery.length>300||noteSearch.query===normalizedQuery&&noteSearch.error)?" · Note search unavailable":""}</span></div><div className={styles.table}><div className={styles.tableHead}><span>Player</span><span className={styles.uidColumn}>UID</span><span>Relationship</span><span className={styles.dateColumn}>Last seen</span><span/></div>{display.slice(current*pageSize,(current+1)*pageSize).map(p=><div className={styles.row+(p.uid===selected?" "+styles.selected:"")} key={p.uid}><div className={styles.person}><button type="button" className={styles.avatarButton} tabIndex={-1} aria-label={"Open "+p.name} onClick={()=>select(p.uid)}><Avatar name={p.name}/></button><span className={styles.personText}><button type="button" className={styles.personName} data-player-uid={p.uid} aria-current={p.uid===selected?"true":undefined} onClick={()=>select(p.uid)}><b>{p.name}</b></button><UIDCopy uid={p.uid} onCopy={copyUid} className={styles.inlineUid}/></span></div><UIDCopy uid={p.uid} onCopy={copyUid} className={styles.uidColumn}/><Badge relationship={p.relationship}/><span className={styles.dateColumn}>{formatDate(latestEncounter(p))}</span><button type="button" onClick={()=>star(p.uid)} aria-label={(p.starred?"Unstar ":"Star ")+p.name} className={styles.star+(p.starred?" "+styles.starred:"")}><Star size={17}/></button></div>)}{!display.length&&<div className={styles.empty}>{activeCategory&&!base.length?"No players in this category.":base.length?(noteSearchPending?"Searching notes…":"No matching players."):"No players yet."}{!base.length&&!activeCategory&&view==="players"&&<button type="button" className={styles.secondary} onClick={()=>setAdding(true)}><Plus size={15}/> Add your first player</button>}</div>}<Pager total={display.length} page={current} setPage={setPage} pageSize={pageSize}/></div></section>
    <ProfileResize workspaceRef={workspaceRef}/>
    {player?.detailsLoaded===false?<section className={styles.profile}><button type="button" className={styles.back} onClick={()=>setMobileProfile(false)}><ArrowLeft size={16}/> Players</button><div className={styles.profileHead}><Avatar name={player.name} large/><div className={styles.profileIdentity}><h2>{player.name}</h2><div className={styles.meta}><UIDCopy uid={player.uid} onCopy={copyUid}/><Badge relationship={player.relationship}/></div></div><button type="button" aria-label={player.starred?"Unstar player":"Star player"} className={styles.star+(player.starred?" "+styles.starred:"")} onClick={()=>star(player.uid)}><Star size={18}/></button></div>{profileLoading(player.uid)}</section>:player?<Profile key={player.uid} player={player} history={playerHistory} categories={state.categories} onCategoryAction={categoryAction} busy={blocked} pendingSave={save.pending.some(item=>"uid" in item.action&&item.action.uid===player.uid)} onCopy={copyUid} onBack={()=>setMobileProfile(false)} onStar={()=>star(player.uid)} onSave={patch=>apply({type:"edit",uid:player.uid,patch,timestamp:now()},"Changes saved")} onEncounter={timestamp=>{void apply({type:"encounter",uid:player.uid,timestamp:timestamp??now(),manual:!!timestamp},"Encounter logged")}}/>:<section className={styles.profile+" "+styles.blankProfile}><UsersRound size={30}/><p>Select a player to view their profile.</p></section>}</div>}
    {view==="categories"&&<CategoryManager categories={state.categories} players={state.players} onAction={categoryAction} onOpen={openCategory} busy={blocked}/>}
    {view==="activity"&&<section className={styles.single}><div className={styles.heading}><p>Recent archive changes</p></div>{state.activityLoaded===false?<div className={styles.empty} role="status">{activityError?<><p>{activityError}</p><button type="button" className={styles.secondary} onClick={()=>setRetryActivity(n=>n+1)}>Retry activity</button></>:<p>Loading activity…</p>}</div>:<EventList items={state.history.map(h=>({...h,message:h.name+" · "+h.message}))}/> }</section>}
    {view==="lookup"&&<section className={styles.single}><div className={styles.lookup}><Sparkles size={36}/><h1>Celestial Archive</h1><p className={styles.muted}>Find a traveler by UID</p><label className={styles.search}><Search size={16}/><input aria-label="Player UID" placeholder="Enter UID" inputMode="numeric" value={lookup} onChange={e=>setLookup(e.target.value.replace(/\D/g,""))}/></label>{!lookup?<p className={styles.muted}>{live?"Enter a recorded UID":"Try 880123456"}</p>:lookupPlayer?<div className={styles.result}><div className={styles.person}><Avatar name={lookupPlayer.name}/><span><b>{lookupPlayer.name}</b><UIDCopy uid={lookupPlayer.uid} onCopy={copyUid}/></span></div><p>First encounter · {formatDate(lookupPlayer.firstEncounter)}</p>{lookupPlayer.detailsLoaded===false?profileLoading(lookupPlayer.uid):lookupPlayer.note&&<p>{lookupPlayer.note}</p>}</div>:<p className={styles.muted}>No traveler found.</p>}</div></section>}
    <footer className={styles.footer}><span>{live?"Staging workspace":"Sample workspace"}</span><div className={styles.footerActions}>{live&&<button type="button" className={styles.refreshAction} disabled={saving||blocked||syncing} onClick={()=>void syncRegistry()} title="Fetch changes from the database" aria-label="Refresh registry"><RefreshCw size={12}/>{syncing?"Refreshing…":"Refresh"}</button>}<span className={styles.connection} role="status" aria-live="polite"><i data-connected={!!live&&!blocked&&!saving} data-saving={saving} aria-hidden="true"/>{blocked?"Save paused":saving?"Saving "+save.pending.length+(save.pending.length===1?" change…":" changes…"):live?"All changes saved":"Local demo"}</span></div></footer></main></div>
    {adding&&<AddPlayer players={state.players} onClose={()=>setAdding(false)} onSelect={select} onAdd={async(uid,name,relationship)=>{if(await apply({type:"add",uid,name,relationship,timestamp:now()},"Player added")){setView("players");setQuery("");setCategoryFilter("");setFilter("all");setPage(0);select(uid)}}}/>}
    {failure&&<div role="alert" className={styles.toast}><span>{failure}</span><button type="button" aria-label="Dismiss error" onClick={()=>setFailure("")}><X size={16}/></button></div>}
    {toast&&!failure&&<div role="status" className={styles.toast}><Check size={16}/>{toast}</div>}
  </div>;
}
