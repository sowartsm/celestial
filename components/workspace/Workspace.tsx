"use client";

import { useCallback, useEffect, useMemo, useState, useRef, useSyncExternalStore, type FormEvent } from "react";
import { Sparkles, UsersRound, Star, History, Search, Sun, Moon, Plus, CalendarPlus, ChevronLeft, ChevronRight, ArrowLeft, Check, X, CalendarDays, LogOut, Pencil, Copy, Folder, RefreshCw, Archive, RotateCcw, SlidersHorizontal, MoreHorizontal, Trash2, ShieldCheck } from "lucide-react";
import { initialWorkspace, reducer, latestEncounter, encounterRecords, actionTouchesPlayer, pipeValues, isGenderTag, relationships, relationshipGroup, relationshipLabel, editableFields, validDateOnly, formatDate, formatTime, anniversary, type Player, type Change, type EditablePlayer, type Relationship, type WorkspaceState, type Action, type Category, type CategoryAction, type BatchOperation, type EncounterRecord } from "@/lib/workspace/model";
import styles from "./workspace.module.css";
import { useWorkspaceTheme } from "./useWorkspaceTheme";
import ProfileResize from "./ProfileResize";
import TagPicker from "./TagPicker";
import FriendAccessManager from "./FriendAccessManager";
import type {FriendAccount,SharingAction} from "@/lib/workspace/friendAccess";
import { CategoryManager, CategoryMembership } from "./Categories";
import {useDocumentVisible} from "./useDocumentVisible";
import {compactProfiles} from "@/lib/workspace/profileCache";
import { BackgroundSaveQueue } from "@/lib/workspace/saveQueue";
import { mergeWorkspaceDelta, type WorkspaceDelta } from "@/lib/workspace/delta";
import { copyText, nextPlayerIndex } from "./interactions";

type View = "players" | "starred" | "archived" | "categories" | "activity" | "lookup" | "sharing";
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
function Field({label,value,onChange,full=false,multiline=false,type="text",disabled=false}:{label:string;value:string;onChange:(v:string)=>void;full?:boolean;multiline?:boolean;type?:"text"|"date";disabled?:boolean}) {
  return <label className={styles.field+(full?" "+styles.full:"")}><span>{label}</span>{multiline?<textarea readOnly={disabled} value={value} onChange={e=>onChange(e.target.value)}/>:<input readOnly={disabled} type={type} value={value} onChange={e=>onChange(e.target.value)}/>}</label>;
}
function MultiValueField({label,value,onChange}:{label:string;value:string;onChange:(v:string)=>void}){
  const [input,setInput]=useState("");
  const values=pipeValues(value);
  const add=()=>{const v=input.trim();if(!v||v.includes("|"))return;if(!values.includes(v))onChange([...values,v].join("|"));setInput("");};
  return <div className={styles.field}><span>{label}</span><div className={styles.categoryChips}>{values.map((v,i)=><span key={v+i} className={styles.categoryChip}>{v}<button type="button" aria-label={"Remove "+v} onClick={()=>onChange(values.filter((_,index)=>i!==index).join("|"))}><X size={13}/></button></span>)}</div><div className={styles.actions}><input aria-label={"Add "+label.toLowerCase()} value={input} onChange={event=>setInput(event.target.value)} onKeyDown={event=>{if(event.key==="Enter"){event.preventDefault();add()}}} placeholder={"Add "+label.toLowerCase()}/><button type="button" className={styles.secondary} onClick={add} disabled={!input.trim()||input.includes("|")}><Plus size={14}/></button></div></div>;
}
const bulkOperationLabels:Record<string,string>={"tag-add":"Add tag","tag-toggle":"Toggle tag",gender:"Set gender",relationship:"Set relationship","relationship-toggle":"Toggle relationship",origin:"Set origin","category-add":"Add to category"};
const genderLabels:Record<string,string>={"":"Not specified",M:"M",F:"F",both:"M / F — review",clear:"Not specified"};
function GenderSelect({value,onChange,disabled=false}:{value:string;onChange:(v:string)=>void;disabled?:boolean}){
  return <TagPicker label="Gender" recentKey="profile-gender" options={value==="both"?["M","F","","both"]:["M","F",""]} selected={[value]} labels={genderLabels} onSelect={v=>{if(v!==value)onChange(v)}} disabled={disabled}/>;
}
function TagField({value,onChange,options,disabled=false,readOnly=false}:{value:string;onChange:(v:string)=>void;options:string[];disabled?:boolean;readOnly?:boolean}){
  const values=[...new Set(pipeValues(value))].filter(v=>!isGenderTag(v));
  const toggle=(tag:string)=>onChange((values.includes(tag)?values.filter(v=>v!==tag):[...values,tag]).join("|"));
  return <div className={styles.full}><TagPicker compact multiple label="Add or remove tags" recentKey="tags" options={options} selected={values} onSelect={toggle} onCreate={tag=>{if(!values.includes(tag))onChange([...values,tag].join("|"))}} disabled={disabled} readOnly={readOnly}/></div>;
}
function relationshipChoices(value:string,existing:string[]){
  // Show one human-readable option per relationship, preserving the selected legacy spelling.
  const choices=new Map<string,string>();
  for(const v of [...relationships,...existing,value])choices.set(relationshipLabel(v).trim().toLowerCase(),v);
  return [...choices.values()].filter(Boolean).sort((a,b)=>relationshipLabel(a).localeCompare(relationshipLabel(b)));
}
function statusLabel(value:string){
  if(!value)return "Not specified";
  const text=value.replace(/[_-]+/g," ").trim();
  return text.charAt(0).toUpperCase()+text.slice(1);
}
function RegistryChoiceField({label,value,options,display,onChange}:{label:string;value:string;options:string[];display:(v:string)=>string;onChange:(v:string)=>void}){
  const values=[...new Set([...options,value,""])];
  const labels=Object.fromEntries(values.map(v=>[v,display(v)]));
  return <div className={styles.field+" "+styles.registryChoiceField}><span>{label}</span><TagPicker label={label} recentKey={label.toLowerCase()} options={values} selected={[value]} labels={labels} onSelect={onChange} onCreate={onChange} customValue placeholder={"Choose "+label.toLowerCase()}/></div>;
}
function RelationshipField({value,onChange,options}:{value:string;onChange:(v:string)=>void;options:string[]}){
  return <RegistryChoiceField label="Relationship" value={value} options={relationshipChoices(value,options)} display={relationshipLabel} onChange={onChange}/>;
}
const noteKeys=["note","friendNote","privateNote"] as const;
const infoKeys=editableFields.filter(k=>!(noteKeys as readonly string[]).includes(k));
function EventList({items,encounters=false}:{items:{timestamp:string;message:string}[];encounters?:boolean}) {
  const [page,setPage]=useState(0);
  const current=Math.min(page,Math.max(0,Math.ceil(items.length/perPage)-1));
  return <>{items.length===0?<p className={styles.empty}>No entries yet.</p>:items.slice(current*perPage,(current+1)*perPage).map((h,i)=><div className={styles.event} key={h.timestamp+"-"+i}><span className={styles.eventIcon}>{encounters?<CalendarDays size={15}/>:<History size={15}/>}</span><div><b>{h.message}</b><small>{formatDate(h.timestamp)} · {formatTime(h.timestamp)} IST</small></div></div>)}{items.length>perPage&&<Pager total={items.length} page={current} setPage={setPage}/>}</>;
}
function EncounterList({player,busy,onChange}:{player:Player;busy:boolean;onChange:(record:EncounterRecord,operation:"edit"|"remove",occurredAt?:string)=>Promise<boolean>}){
  const records=encounterRecords(player);
  const [page,setPage]=useState(0);
  const [menu,setMenu]=useState<string|null>(null);
  const [editing,setEditing]=useState<string|null>(null);
  const [date,setDate]=useState("");
  const [error,setError]=useState("");
  const disabled=busy||!!player.archivedAt;
  const current=Math.min(page,Math.max(0,Math.ceil(records.length/perPage)-1));
  function edit(record:EncounterRecord){
    const time=Date.parse(record.occurredAt);
    setDate(new Date(time+330*60000).toISOString().slice(0,19));setEditing(record.id);setMenu(null);setError("");
  }
  async function change(record:EncounterRecord,operation:"edit"|"remove"){
    setError("");
    let occurredAt:string|undefined;
    if(operation==="edit"){
      const parsed=new Date(date+"+05:30");
      if(!date||!Number.isFinite(parsed.getTime())||parsed.getTime()>Date.now()){setError("Choose a valid past date and time (IST).");return;}
      if(parsed.getTime()===Date.parse(record.occurredAt)){setEditing(null);return;}
      occurredAt=parsed.toISOString();
    }else if(!window.confirm("Remove this encounter? Its original date and removal will remain in History."))return;
    if(await onChange(record,operation,occurredAt)){setMenu(null);setEditing(null);}
  }
  return <>{!records.length?<p className={styles.empty}>No encounters recorded.</p>:records.slice(current*perPage,(current+1)*perPage).map((record,i)=><div className={styles.encounterItem} key={record.id}>
    <div className={styles.event}><span className={styles.eventIcon}><CalendarDays size={15}/></span><div className={styles.encounterText}><b>{current*perPage+i===records.length-1?"First encounter":"Encounter recorded"}</b><small>{formatDate(record.occurredAt)} · {formatTime(record.occurredAt)} IST</small></div>{!player.archivedAt&&<button type="button" className={styles.icon} aria-label={"Manage encounter "+formatDate(record.occurredAt)+" "+formatTime(record.occurredAt)} aria-expanded={menu===record.id} disabled={disabled} onClick={()=>{setMenu(menu===record.id?null:record.id);setEditing(null);setError("")}}><MoreHorizontal size={19}/></button>}</div>
    {menu===record.id&&!disabled&&<div className={styles.encounterMenu}><button type="button" className={styles.secondary} onClick={()=>edit(record)}><Pencil size={14}/> Edit date and time</button><button type="button" className={styles.secondary} onClick={()=>void change(record,"remove")}><Trash2 size={14}/> Remove encounter</button></div>}
    {editing===record.id&&!player.archivedAt&&<form className={styles.encounterEdit} onSubmit={event=>{event.preventDefault();void change(record,"edit")}}><label className={styles.field}><span>Encounter date and time (IST)</span><input type="datetime-local" step="1" value={date} onChange={event=>setDate(event.target.value)} required disabled={disabled}/></label><div className={styles.actions}><button type="button" className={styles.secondary} onClick={()=>{setEditing(null);setError("")}}>Cancel</button><button type="submit" className={styles.primary} disabled={disabled||!date}><Check size={14}/> Save</button></div>{error&&<p role="alert" className={styles.error}>{error}</p>}</form>}
  </div>)}{records.length>perPage&&<Pager total={records.length} page={current} setPage={p=>{setPage(p);setMenu(null);setEditing(null)}}/>}</>;
}
function Profile({player,history,onSave,onStar,onEncounter,onBack,onCopy,categories,tagOptions,relationshipOptions,originOptions,friendStatusOptions,onCategoryAction,busy,pendingSave,onArchive,onPermanentDelete,onEncounterChange}:{player:Player;history:Change[];categories:Category[];tagOptions:string[];relationshipOptions:string[];originOptions:string[];friendStatusOptions:string[];onCategoryAction:(action:CategoryAction)=>Promise<boolean>;busy:boolean;pendingSave:boolean;onCopy:(uid:string)=>void;onSave:(patch:Partial<EditablePlayer>)=>Promise<boolean>;onStar:()=>void;onEncounter:(timestamp?:string)=>void;onBack:()=>void;onArchive:()=>void;onPermanentDelete:(confirmation:string)=>Promise<boolean>;onEncounterChange:(record:EncounterRecord,operation:"edit"|"remove",occurredAt?:string)=>Promise<boolean>}) {
  const [tab,setTab]=useState<Tab>("info");
  const [editing,setEditing]=useState(false);
  const [draft,setDraft]=useState<EditablePlayer>(player);
  const [error,setError]=useState("");
  const [manualTime,setManualTime]=useState("");
  const [confirmDelete,setConfirmDelete]=useState(false);
  const [deleteUid,setDeleteUid]=useState("");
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
    <div className={styles.profileHead}><Avatar name={player.name} large/><div className={styles.profileIdentity}><h2>{player.name}</h2><div className={styles.meta}><UIDCopy uid={player.uid} onCopy={onCopy}/><Badge relationship={player.relationship}/></div></div><button type="button" aria-label={player.starred?"Unstar player":"Star player"} className={styles.star+(player.starred?" "+styles.starred:"")} onClick={onStar} disabled={!!player.archivedAt||busy}><Star size={18}/></button></div>
    <div className={styles.actions}><button type="button" className={styles.secondary} disabled={busy||!!player.archivedAt&&pendingSave} onClick={()=>{if((notesDirty||editing&&infoDirty)&&!window.confirm("Discard unsaved changes?"))return;onArchive()}}>{player.archivedAt?<><RotateCcw size={15}/> Restore</>:<><Archive size={15}/> Archive</>}</button>{player.archivedAt?<span className={styles.muted}>Archived {formatDate(player.archivedAt)}</span>:<button type="button" className={styles.primary} onClick={()=>{onEncounter();setTab("encounters")}}><CalendarPlus size={16}/> Log encounter</button>}<button type="button" className={styles.secondary} onClick={()=>setTab("encounters")}><CalendarDays size={15}/> {player.encounters.length}</button></div>
    {player.archivedAt&&<div className={styles.permanentDelete}>
      {!confirmDelete?<button type="button" className={styles.danger} disabled={busy||pendingSave} onClick={()=>{setDeleteUid("");setConfirmDelete(true)}}><Trash2 size={15}/> Delete permanently</button>:
        <form onSubmit={async event=>{event.preventDefault();if(deleteUid!==player.uid||busy||pendingSave)return;if(await onPermanentDelete(deleteUid)){setConfirmDelete(false);setDeleteUid("")}}}>
          <p>This permanently removes {player.name}, their notes, encounters, history and category memberships. It cannot be undone.</p>
          <label className={styles.field}><span>Type UID {player.uid} to confirm</span><input autoFocus inputMode="numeric" autoComplete="off" value={deleteUid} onChange={event=>setDeleteUid(event.target.value)} required disabled={busy||pendingSave}/></label>
          <div className={styles.actions}><button type="button" className={styles.secondary} onClick={()=>{setConfirmDelete(false);setDeleteUid("")}}>Cancel</button><button type="submit" className={styles.danger} disabled={busy||pendingSave||deleteUid!==player.uid}><Trash2 size={15}/> Delete permanently</button></div>
        </form>}
    </div>}
    <div className={styles.tabs} role="tablist" aria-label="Player details">{tabs.map(([id,label])=><button type="button" role="tab" aria-selected={tab===id} className={tab===id?styles.activeTab:""} onClick={()=>setTab(id)} key={id}>{label}{id==="notes"&&notesDirty?" •":""}</button>)}</div>
    {tab==="info"&&<><div className={styles.stats}><div><small>First met</small><b>{formatDate(player.firstEncounter)}</b></div><div><small>Last encounter</small><b>{formatDate(player.encounters[0])}</b></div></div>
    <div className={styles.sectionHead}><h3>Player details</h3>{!editing&&!player.archivedAt&&<button type="button" className={styles.textAction} onClick={()=>{resetInfo();setEditing(true)}}><Pencil size={14}/> Edit</button>}</div>
    {editing?<form onSubmit={save}><div className={styles.fields}><Field label="Name" value={draft.name} onChange={v=>change("name",v)}/><MultiValueField label="Nicknames" value={draft.nickname} onChange={v=>change("nickname",v)}/><RelationshipField value={draft.relationship} options={relationshipOptions} onChange={v=>change("relationship",v)}/><RegistryChoiceField label="Origin" value={draft.origin} options={originOptions} display={v=>v||"Not specified"} onChange={v=>change("origin",v)}/><Field label="In-game name" value={draft.gameId} onChange={v=>change("gameId",v)}/><Field label="Birthday" type="date" value={draft.dob} onChange={v=>change("dob",v)}/><RegistryChoiceField label="Friend status" value={draft.friend_status} options={friendStatusOptions} display={statusLabel} onChange={v=>change("friend_status",v)}/><div className={styles.field}><span>Gender</span><GenderSelect value={draft.gender} onChange={v=>change("gender",v)}/></div><TagField value={draft.tags} onChange={v=>change("tags",v)} options={tagOptions}/><Field label="Original file reference" value={draft.file} onChange={v=>change("file",v)} full/></div><div className={styles.save}><button type="button" className={styles.secondary} onClick={()=>{resetInfo();setEditing(false);setError("")}}>Cancel</button><button className={styles.primary} type="submit" disabled={!infoDirty}><Check size={15}/> Save changes</button></div></form>:<><dl className={styles.detailGrid+" "+styles.profileDetails}><div><dt>Nickname</dt><dd>{player.nickname||"—"}</dd></div><div><dt>Relationship</dt><dd>{relationshipLabel(player.relationship)}</dd></div><div><dt>Origin</dt><dd>{player.origin||"—"}</dd></div><div><dt>In-game name</dt><dd>{player.gameId||"—"}</dd></div><div><dt>Birthday</dt><dd>{player.dob?formatDate(player.dob):"—"}</dd></div><div><dt>Friend status</dt><dd>{statusLabel(player.friend_status)}</dd></div><div><dt>Gender</dt><dd><GenderSelect value={player.gender} disabled={busy||!!player.archivedAt} onChange={v=>void onSave({gender:v})}/></dd></div><div className={styles.wideDetail}><dt className={styles.srOnly}>Tags</dt><dd className={styles.inlineTags}><TagField value={player.tags} onChange={v=>void onSave({tags:v})} options={tagOptions} disabled={busy} readOnly={!!player.archivedAt}/></dd></div>{player.file&&<div className={styles.wideDetail}><dt>Original file reference</dt><dd>{player.file}</dd></div>}</dl>
    {categories.length>0&&<CategoryMembership categories={categories} uid={player.uid} onAction={onCategoryAction} busy={busy||!!player.archivedAt}/>}
    <section className={styles.summarySection}><div className={styles.sectionHead}><h3>Notes</h3><button type="button" className={styles.textAction} onClick={()=>setTab("notes")}>Open notes <ChevronRight size={14}/></button></div><p className={styles.notePreview}>{player.note||"No public note."}</p></section>
    <section className={styles.summarySection}><div className={styles.sectionHead}><h3>Recent encounters</h3><button type="button" className={styles.textAction} onClick={()=>setTab("encounters")}>View all <ChevronRight size={14}/></button></div>{player.encounters.length?player.encounters.slice(0,2).map((timestamp,i)=><div className={styles.recentEncounter} key={timestamp+"-"+i}><CalendarDays size={15}/><span>{formatDate(timestamp)}</span><small>{formatTime(timestamp)} IST</small></div>):<p className={styles.notePreview}>No encounters recorded.</p>}</section></>}
    </>}
    {tab==="notes"&&<form onSubmit={save}><div className={styles.fields}><Field label="Public note" value={draft.note} onChange={v=>change("note",v)} full multiline disabled={!!player.archivedAt}/><Field label="Friends note" value={draft.friendNote} onChange={v=>change("friendNote",v)} full multiline disabled={!!player.archivedAt}/><Field label="Private note" value={draft.privateNote} onChange={v=>change("privateNote",v)} full multiline disabled={!!player.archivedAt}/></div><div className={styles.save}><span className={styles.dirtyStatus} role="status">{notesDirty?"Unsaved changes":busy?"Save paused":pendingSave?"Saving in background…":"Saved"}</span><button className={styles.primary} type="submit" disabled={!notesDirty||!!player.archivedAt||busy}><Check size={15}/> Save notes</button></div></form>}
    {tab==="encounters"&&<><div className={styles.stats}><div><small>Encounters</small><b>{player.encounters.length}</b></div><div><small>Anniversary</small><b>{anniversary(player.firstEncounter)}</b></div></div><div className={styles.manualEncounter}><label className={styles.field}><span>Past encounter (device local time)</span><input type="datetime-local" value={manualTime} onChange={e=>setManualTime(e.target.value)}/></label><button type="button" className={styles.secondary} disabled={!manualTime||!!player.archivedAt||busy} onClick={manualEncounter}><CalendarPlus size={15}/> Log past encounter</button></div><EncounterList player={player} busy={busy||pendingSave} onChange={onEncounterChange}/></>}
    {tab==="history"&&<EventList key="history" items={history}/>}
    {error&&<p role="alert" className={styles.error}>{error}</p>}
  </section>
}

function AddPlayer({players,onAdd,onClose,onSelect}:{players:Player[];onAdd:(uid:string,name:string,relationship:Relationship)=>void;onClose:()=>void;onSelect:(uid:string)=>void}) {
  const [uid,setUid]=useState("");const [name,setName]=useState("");const [rel,setRel]=useState<Relationship>("Traveler");const [error,setError]=useState("");
  const submit=(event:FormEvent)=>{event.preventDefault();if(!/^\d+$/.test(uid.trim())||!name.trim()){setError("Enter a numeric UID and a name.");return;}if(players.some(p=>p.uid===uid.trim())){setError("UID already exists.");return;}onAdd(uid.trim(),name.trim(),rel);};
  return <div className={styles.overlay} onClick={e=>{if(e.target===e.currentTarget)onClose()}}><section className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className={styles.modalHead}><h2 id="modal-title">Add player</h2><button type="button" className={styles.icon} aria-label="Close" onClick={onClose}><X size={18}/></button></div><form onSubmit={submit}><div className={styles.fields}><label className={styles.field+" "+styles.full}><span>UID</span><input autoFocus inputMode="numeric" required value={uid} onChange={e=>{setUid(e.target.value.replace(/\D/g,""));setError("")}} placeholder="880123456"/></label><Field label="Name" value={name} onChange={setName} full/><label className={styles.field+" "+styles.full}><span>Relationship</span><select value={rel} onChange={e=>setRel(e.target.value as Relationship)}>{relationships.map(r=><option key={r}>{r}</option>)}</select></label></div><p className={styles.muted}>First encounter uses the current date and time.</p>{error&&<p className={styles.error} role="alert">{error} {players.some(p=>p.uid===uid)&&<button type="button" className={styles.secondary} onClick={()=>onSelect(uid)}>Open profile</button>}</p>}<div className={styles.save}><button type="button" className={styles.secondary} onClick={onClose}>Cancel</button><button type="submit" className={styles.primary}><Plus size={16}/> Add player</button></div></form></section></div>;
}

type LiveWorkspace = { initial: WorkspaceState; mutate: (action: Action) => Promise<WorkspaceDelta>; reload: () => Promise<WorkspaceState>; loadPlayer:(uid:string)=>Promise<WorkspaceDelta>; loadActivity:()=>Promise<WorkspaceDelta>; searchNotes:(query:string)=>Promise<string[]>; signOut: () => void;loadSharing:()=>Promise<FriendAccount[]>;changeSharing:(action:SharingAction)=>Promise<void> };
export default function Workspace({live}: {live?: LiveWorkspace} = {}) {
  const [queue]=useState(()=>new BackgroundSaveQueue<WorkspaceState,Action,WorkspaceDelta>(live?.initial??initialWorkspace(),(state:WorkspaceState,action:Action)=>{
    const next=reducer(state,action);
    // Destructive operations stay visible until the server confirms success.
    if(live&&action.type==="permanent-delete"&&next!==state)return {...state};
    // Live starring is persisted in categories, not in player-history snapshots.
    return live&&action.type==="star"&&next!==state?{...next,history:state.history}:next;
  },live?{mutate:live.mutate,merge:mergeWorkspaceDelta,reload:live.reload}:undefined));
  const save=useSyncExternalStore(queue.subscribe,queue.getSnapshot,queue.getSnapshot);
  const state=save.visible;
  const visible=useDocumentVisible();
  const saving=save.pending.length>0&&!save.problem;
  const blocked=!!save.problem;
  const workspaceRef=useRef<HTMLDivElement|null>(null);
  const keyboardFocus=useRef(false);
  const [failure,setFailure]=useState("");
  const [syncing,setSyncing]=useState(false);
  async function syncRegistry(){
    if(syncing||saving||blocked)return;
    setSyncing(true);setFailure("");
    try{if(await queue.sync()){setToast("Registry refreshed");setNoteEpoch(n=>n+1);setNoteSearch({query:"",uids:new Set()});}else setToast("Refresh skipped while saving");}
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
  const [selected,setSelected]=useState(live?.initial.players.find(p=>!p.archivedAt)?.uid ?? (live?"":"880123456"));const [mobileProfile,setMobileProfile]=useState(false);
  const [categoryFilter,setCategoryFilter]=useState("");
  const [query,setQuery]=useState("");const [filter,setFilter]=useState<Filter>("all");const [sort,setSort]=useState("recent");const [page,setPage]=useState(0);
  const [advanced,setAdvanced]=useState(false);
  const [tagFilter,setTagFilter]=useState("");const [genderFilter,setGenderFilter]=useState("");const [originFilter,setOriginFilter]=useState("");const [relFilter,setRelFilter]=useState("");const [dateFilter,setDateFilter]=useState("");
  const [includeNotes,setIncludeNotes]=useState(false);
  const [noteEpoch,setNoteEpoch]=useState(0);
  const [selectMode,setSelectMode]=useState(false);const [chosen,setChosen]=useState<Set<string>>(new Set());const [chosenPageKey,setChosenPageKey]=useState("");
  const [bulkOp,setBulkOp]=useState<BatchOperation>("tag-add");const [bulkValue,setBulkValue]=useState("");
  const [quickMode,setQuickMode]=useState(false);
  const [pageSize,setPageSize]=useState(12);const [narrow,setNarrow]=useState(false);
  useEffect(()=>{const resize=()=>{setNarrow(window.innerWidth<=780);setPageSize(window.innerWidth<=780?8:Math.max(8,Math.min(18,Math.floor((window.innerHeight-240)/43))))};resize();window.addEventListener("resize",resize,{passive:true});return()=>window.removeEventListener("resize",resize)},[]);
  const [adding,setAdding]=useState(false);const [toast,setToast]=useState("");const [lookup,setLookup]=useState("");
  async function copyUid(uid:string){try{await copyText(uid);setFailure("");setToast("UID copied");}catch{setFailure("Clipboard unavailable. Copy the UID manually.");}}
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();if(!blocked)setAdding(true)}if(e.key==="Escape")setAdding(false)};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);},[blocked]);
  useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(""),2400);return()=>clearTimeout(timer)},[toast]);
  const activeCategory=state.categories.find(c=>c.id===categoryFilter);
  const activePlayers=useMemo(()=>state.players.filter(p=>!p.archivedAt),[state.players]);
  const archiveCount=state.players.length-activePlayers.length;
  const registryView=["players","starred","archived"].includes(view);
  const base=useMemo(()=>{const members=activeCategory?new Set(activeCategory.uids):null;return state.players.filter(p=>(view==="archived"?!!p.archivedAt:!p.archivedAt)&&(view!=="starred"||p.starred)&&(!members||members.has(p.uid)))},[state.players,view,activeCategory]);
  const tagOptions=useMemo(()=>{
    const values=[...new Set(state.players.flatMap(p=>pipeValues(p.tags)))].filter(v=>!isGenderTag(v));
    return values.sort((a,b)=>a.localeCompare(b));
  },[state.players]);
  const relationshipOptions=useMemo(()=>[...new Set(state.players.map(p=>p.relationship).filter(Boolean))],[state.players]);
  const originOptions=useMemo(()=>[...new Set(state.players.map(p=>p.origin).filter(v=>v.trim()))].sort((a,b)=>a.localeCompare(b)),[state.players]);
  const friendStatusOptions=useMemo(()=>[...new Set(["no_interaction",...state.players.map(p=>p.friend_status).filter(Boolean)])].sort((a,b)=>statusLabel(a).localeCompare(statusLabel(b))),[state.players]);
  const facets=useMemo(()=>({tags:[...new Set(base.flatMap(p=>pipeValues(p.tags)))].sort(),origins:[...new Set(base.map(p=>p.origin).filter(Boolean))].sort(),rels:[...new Set(base.map(p=>p.relationship).filter(Boolean))].sort()}),[base]);
  const normalizedQuery=query.trim().toLowerCase();
  const [noteSearch,setNoteSearch]=useState<{query:string;uids:Set<string>;error?:boolean}>({query:"",uids:new Set()});
  const searchNotes=live?.searchNotes;
  useEffect(()=>{
    if(!includeNotes||!searchNotes||!normalizedQuery||normalizedQuery.length>300||!registryView)return;
    let active=true;
    const timer=setTimeout(()=>{void searchNotes(normalizedQuery).then(uids=>{
      if(active)setNoteSearch({query:normalizedQuery,uids:new Set(uids)});
    }).catch(()=>{if(active)setNoteSearch({query:normalizedQuery,uids:new Set(),error:true})});},300);
    return()=>{active=false;clearTimeout(timer)};
  },[searchNotes,normalizedQuery,registryView,includeNotes,noteEpoch,save.problem?.refreshed]);
  const noteSearchPending=includeNotes&&!!searchNotes&&!!normalizedQuery&&normalizedQuery.length<=300&&noteSearch.query!==normalizedQuery;
  const display=useMemo(()=>{const q=normalizedQuery;return base.filter(p=>(!q||[p.uid,p.name,p.nickname,p.tags,p.origin,p.gameId,p.friend_status,p.file,p.relationship,relationshipLabel(p.relationship)].some(v=>v.toLowerCase().includes(q))||(includeNotes&&(p.detailsLoaded===false?noteSearch.query===q&&noteSearch.uids.has(p.uid):[p.note,p.friendNote,p.privateNote].some(v=>v.toLowerCase().includes(q)))))&&(filter==="all"||relationshipGroup(p.relationship)===filter)&&(!genderFilter||(p.gender||"unspecified")===genderFilter)&&(!tagFilter||pipeValues(p.tags).includes(tagFilter))&&(!originFilter||p.origin===originFilter)&&(!relFilter||p.relationship===relFilter)&&(!dateFilter||(dateFilter==="dated"?!!p.firstEncounter:!p.firstEncounter))).sort((a,b)=>{
    if(sort==="name"||sort==="name-desc")return a.name.localeCompare(b.name)*(sort==="name-desc"?-1:1);
    if(sort==="uid"||sort==="uid-desc")return a.uid.localeCompare(b.uid,"en",{numeric:true})*(sort==="uid-desc"?-1:1);
    const first=sort==="first"||sort==="first-desc",asc=sort==="first"||sort==="recent-asc";
    const x=Date.parse(first?a.firstEncounter:latestEncounter(a)),y=Date.parse(first?b.firstEncounter:latestEncounter(b));
    return !Number.isFinite(x)?(Number.isFinite(y)?1:0):!Number.isFinite(y)?-1:(x-y)*(asc?1:-1);
  });},[base,normalizedQuery,filter,sort,noteSearch,includeNotes,tagFilter,genderFilter,originFilter,relFilter,dateFilter]);
  // Scope all bulk mutations to the exact set of rows rendered on this page.
  const current=Math.min(page,Math.max(0,Math.ceil(display.length/pageSize)-1));
  const pagePlayers=display.slice(current*pageSize,(current+1)*pageSize);
  const pageKey=JSON.stringify([view,categoryFilter,sort,current,pageSize,pagePlayers.map(p=>p.uid)]);
  // Reset before rendering a different page, including async search and resize changes.
  if(chosenPageKey!==pageKey){setChosenPageKey(pageKey);setChosen(new Set());}
  const displayedChosen=chosenPageKey===pageKey?pagePlayers.filter(p=>chosen.has(p.uid)):[];
  const allChosen=pagePlayers.length>0&&displayedChosen.length===pagePlayers.length;
  const toggleChosen=(uid:string)=>{if(!pagePlayers.some(p=>p.uid===uid))return;setChosen(prev=>{const next=new Set(chosenPageKey===pageKey?prev:[]);if(next.has(uid))next.delete(uid);else next.add(uid);return next})};
  const resetSelection=()=>{setChosen(new Set());setSelectMode(false);setQuickMode(false)};
  async function batch(operation:BatchOperation,uids:string[],value?:string){
    if(!uids.length||blocked)return false;
    if(save.pending.some(item=>item.action.type==="permanent-delete"&&uids.some(uid=>actionTouchesPlayer(item.action,uid)))){setFailure("Wait for the deletion to finish.");return false;}
    if(operation==="gender"&&!["M","F","clear"].includes(value??"")||operation.startsWith("tag-")&&isGenderTag(value??"")){setFailure("Use the separate Gender field for M/F.");return false;}
    if(["tag-add","tag-toggle","relationship","relationship-toggle","origin","category-add"].includes(operation)&&(!value?.trim()||value.length>500||operation.startsWith("tag-")&&value.includes("|"))){setFailure("Enter a valid value (tags cannot contain |).");return false}
    if(operation==="archive"&&!window.confirm("Archive "+uids.length+" player(s)? Their information and history will be preserved."))return false;
    const ok=await apply({type:"batch",operation,uids,value,timestamp:now()},operation==="archive"?"Players archived":operation==="restore"?"Players restored":"Batch updated");
    if(ok&&(operation==="archive"||operation==="restore")){setSelected("");setMobileProfile(false)}
    return ok;
  }
  async function submitBulk(operation:BatchOperation,value?:string){
    if(await batch(operation,displayedChosen.map(p=>p.uid),value))resetSelection();
  }
  function resetFilters(){setTagFilter("");setGenderFilter("");setOriginFilter("");setRelFilter("");setDateFilter("");setFilter("all");setPage(0);setChosen(new Set())}
  const player=state.players.find(p=>p.uid===selected&&(view==="archived"?!!p.archivedAt:!p.archivedAt));
  async function permanentlyDelete(confirmation:string){
    if(view!=="archived"||!player?.archivedAt||confirmation!==player.uid||saving||syncing||blocked)return false;
    return apply({type:"permanent-delete",uid:player.uid,archivedAt:player.archivedAt,confirmation,timestamp:now()},"Player permanently deleted");
  }
  useEffect(()=>{
    if(view==="archived"&&selected&&!state.players.some(p=>p.uid===selected)){
      setSelected("");setMobileProfile(false);setChosen(prev=>{const next=new Set(prev);next.delete(selected);return next});
    }
  },[view,selected,state.players]);
  const playerHistory=useMemo(()=>state.history.filter(h=>h.uid===selected),[state.history,selected]);
  useEffect(()=>{
    function arrow(event:KeyboardEvent){
      if(adding||!registryView||!display.length||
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
  },[adding,view,registryView,display,selected,current,pageSize]);
  useEffect(()=>{
    if(!keyboardFocus.current)return;
    keyboardFocus.current=false;
    const button=workspaceRef.current?.querySelector<HTMLButtonElement>('button[data-player-uid="'+CSS.escape(selected)+'"]');
    if(button?.getClientRects().length){button.focus({preventScroll:true});button.scrollIntoView({block:"nearest",inline:"nearest"});}
  },[selected,current]);
  const select=(uid:string)=>{const p=state.players.find(p=>p.uid===uid);if(!p){setSelected(uid);setMobileProfile(true);setAdding(false);return}setSelected(uid);setMobileProfile(true);setAdding(false);if(p.archivedAt&&view!=="archived"){setView("archived");setCategoryFilter("");resetFilters()}else if(!p.archivedAt&&!["players","starred"].includes(view)){setView("players");setCategoryFilter("");resetFilters()}};
  const navigate=(next:View)=>{setView(next);setCategoryFilter("");setQuery("");resetFilters();resetSelection();setMobileProfile(false);setSelected(state.players.find(p=>next==="archived"?!!p.archivedAt:!p.archivedAt&&(next!=="starred"||p.starred))?.uid??"")};
  const star=(uid:string)=>{void apply({type:"star",uid,timestamp:now()},"Star updated")};
  function filterCategory(id:string){
    setCategoryFilter(id);setPage(0);setMobileProfile(false);resetSelection();
    const category=state.categories.find(c=>c.id===id);
    if(category){
      const uids=new Set(category.uids);
      if(!uids.has(selected))setSelected(activePlayers.find(p=>uids.has(p.uid)&&(view!=="starred"||p.starred))?.uid??"");
    }else if(!selected)setSelected(activePlayers.find(p=>view!=="starred"||p.starred)?.uid??"");
  }
  function openCategory(id:string){
    setView("players");setQuery("");resetFilters();
    setCategoryFilter(id);setPage(0);setMobileProfile(false);
    const members=new Set(state.categories.find(c=>c.id===id)?.uids??[]);
    setSelected(activePlayers.find(p=>members.has(p.uid))?.uid??"");
  }
  async function categoryAction(action:CategoryAction){
    const message=action.type==="category-create"?"Category created":action.type==="category-rename"?"Category renamed":action.type==="category-delete"?"Category deleted":action.member?"Added to category":"Removed from category";
    const saved=await apply(action,message);
    if(saved&&action.type==="category-delete"&&categoryFilter===action.id)setCategoryFilter("");
    return saved;
  }
  const lookupPlayer=activePlayers.find(p=>p.uid===lookup);
  const target=view==="lookup"?lookupPlayer:registryView?player:undefined;
  const targetUid=target?.detailsLoaded===false?target.uid:null;
  const confirmedTarget=save.confirmed.players.find(p=>p.uid===targetUid);
  const targetBusy=save.pending.some(item=>targetUid!==null&&actionTouchesPlayer(item.action,targetUid));
  const [profileError,setProfileError]=useState<{uid:string;message:string}|null>(null);
  const [retryProfile,setRetryProfile]=useState(0);
  const loadPlayer=live?.loadPlayer;
  // Coalesce prefetch and click requests for the same confirmed player version.
  // The queue still rejects stale reads after a mutation, archive or refresh.
  const inFlightProfiles=useRef(new Map<string,{record:Player;promise:Promise<boolean>}>());
  const requestProfile=useCallback((uid:string)=>{
    const snapshot=queue.getSnapshot();
    const record=snapshot.confirmed.players.find(p=>p.uid===uid);
    if(!loadPlayer||!record||record.detailsLoaded!==false||snapshot.problem?.refreshing||
      snapshot.pending.some(item=>actionTouchesPlayer(item.action,uid)))return Promise.resolve(false);
    const existing=inFlightProfiles.current.get(uid);
    if(existing?.record===record)return existing.promise;
    const promise:Promise<boolean>=queue.hydrate(()=>loadPlayer(uid),a=>actionTouchesPlayer(a,uid),
      (before,after)=>before.players.find(p=>p.uid===uid)===after.players.find(p=>p.uid===uid))
      .finally(()=>{if(inFlightProfiles.current.get(uid)?.promise===promise)inFlightProfiles.current.delete(uid)});
    inFlightProfiles.current.set(uid,{record,promise});
    return promise;
  },[queue,loadPlayer]);
  const prefetchUid=registryView&&normalizedQuery&&display.length===1&&display[0].detailsLoaded===false?display[0].uid:"";
  useEffect(()=>{
    if(!visible||!prefetchUid||!loadPlayer||save.problem?.refreshing)return;
    // Only a unique search result is warmed; no background full-registry reads.
    const timer=window.setTimeout(()=>{void requestProfile(prefetchUid).catch(()=>{});},200);
    return()=>window.clearTimeout(timer);
  },[visible,prefetchUid,loadPlayer,requestProfile,save.problem?.refreshing]);
  useEffect(()=>{
    if(!targetUid||!loadPlayer||targetBusy||save.problem?.refreshing)return;
    if(view!=="lookup"&&(narrow||window.innerWidth<=780)&&!mobileProfile)return;
    let active=true;
    setProfileError(null);
    void requestProfile(targetUid).catch(error=>{if(active)setProfileError({uid:targetUid,message:error instanceof Error?error.message:"Unable to load profile."})});
    return()=>{active=false};
  },[requestProfile,loadPlayer,targetUid,confirmedTarget,targetBusy,save.problem?.refreshing,view,mobileProfile,narrow,retryProfile]);
  useEffect(()=>{
    if(!live||save.pending.length||save.problem)return;
    const keep=new Set([target?.uid,prefetchUid].filter((uid):uid is string=>!!uid));
    // Keep the active profile (including unsaved form drafts) intact. When
    // hidden, release other hydrated profiles and off-screen activity.
    queue.compact(current=>compactProfiles(current,keep,visible?12:keep.size,!visible&&view!=="activity"));
  },[live,queue,save.confirmed,save.pending.length,save.problem,target?.uid,prefetchUid,visible,view]);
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
  const navs=[{id:"players" as const,label:"Players",Icon:UsersRound},{id:"starred" as const,label:"Starred",Icon:Star},{id:"archived" as const,label:"Archived",Icon:Archive},{id:"categories" as const,label:"Categories",Icon:Folder},{id:"activity" as const,label:"Activity",Icon:History},{id:"lookup" as const,label:"Lookup",Icon:Search}];
  const tabs:[Filter,string,number][]=[["all","All",base.length],["friend","Friends",base.filter(p=>relationshipGroup(p.relationship)==="friend").length],["coop","Co-op",base.filter(p=>relationshipGroup(p.relationship)==="coop").length],["traveler","Travelers",base.filter(p=>relationshipGroup(p.relationship)==="traveler").length]];
  return <div className={styles.root+" "+styles.appRoot} data-theme={theme}><div className={styles.shell}><nav className={styles.rail} aria-label="Archive navigation"><div className={styles.navBrand}><div className={styles.logo}><Sparkles size={20}/></div><b>Celestial</b></div>{navs.map(({id,label,Icon})=><button key={id} type="button" aria-current={view===id?"page":undefined} className={view===id?styles.activeNav:""} onClick={()=>navigate(id)}><Icon size={20}/><span>{label}</span></button>)}<span className={styles.spacer}/><button type="button" className={styles.railTheme} onClick={toggleTheme} aria-label="Switch appearance">{theme==="dark"?<Sun size={20}/>:<Moon size={20}/>}<span>Theme</span></button></nav>
    <main className={styles.main}><header className={styles.top}><div className={styles.brand}><h1>{view==="sharing"?"Friend access":navs.find(n=>n.id===view)?.label}</h1><span>Admin workspace</span></div><div className={styles.actions}><span className={styles.demo}>{live?"Staging · live data":"Development · sample data"}</span>{live&&<button type="button" className={styles.icon} aria-label="Friend access" title="Friend access" aria-pressed={view==="sharing"} onClick={()=>navigate(view==="sharing"?"players":"sharing")}><ShieldCheck size={18}/></button>}{live&&<button type="button" className={styles.icon} disabled={saving||blocked} onClick={live.signOut} aria-label="Sign out" title="Sign out"><LogOut size={17}/></button>}<button type="button" className={styles.icon+" "+styles.mobileTheme} onClick={toggleTheme} aria-label="Switch appearance">{theme==="dark"?<Sun size={18}/>:<Moon size={18}/>}</button><button type="button" className={styles.primary} disabled={blocked} onClick={()=>setAdding(true)}><Plus size={17}/> Add player <kbd>Ctrl K</kbd></button></div></header>
    {save.problem&&<section className={styles.saveProblem} role="alert">
      <div><b>Background saving paused</b><p>Could not confirm “{save.problem.failed.description}”. {save.problem.message}</p><p>{save.problem.refreshing?"Checking the database…":save.problem.refreshed?"Showing confirmed database data. Check the failed change before repeating it.":"Unable to confirm database state. "+(save.problem.refreshError??"")}</p>{save.pending.length>0&&<p>{save.pending.length} later {save.pending.length===1?"change is":"changes are"} waiting, not yet sent.</p>}</div>
      <div className={styles.actions}>{save.problem.refreshed?<><button type="button" className={styles.primary} onClick={queue.resume}>{save.pending.length?"Continue queued saves":"Continue"}</button>{save.pending.length>0&&<button type="button" className={styles.secondary} onClick={queue.discard}>Discard waiting changes</button>}</>:<><button type="button" className={styles.primary} disabled={save.problem.refreshing} onClick={()=>void queue.refresh()}>Check database again</button>{live&&!save.problem.refreshing&&<button type="button" className={styles.secondary} onClick={()=>{if(window.confirm("Discard waiting changes and sign out? The failed request may already have been saved.")){queue.abandon();live.signOut()}}}>Discard and sign out</button>}</>}</div>
    </section>}
    {registryView&&<div ref={workspaceRef} className={styles.workspace+(mobileProfile?" "+styles.showProfile:"")}><section className={styles.registry} aria-keyshortcuts="ArrowUp ArrowDown"><div className={styles.tools}><label className={styles.search}><Search size={16}/><input aria-label="Search players" placeholder="Search name, UID, tags…" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);setChosen(new Set())}}/></label>{view!=="archived"&&state.categories.length>0&&<select className={styles.categorySelect} aria-label="Filter by category" value={activeCategory?.id??""} onChange={e=>filterCategory(e.target.value)}><option value="">All categories</option>{state.categories.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select>}<select aria-label="Filter by gender" value={genderFilter} onChange={e=>{setGenderFilter(e.target.value);setPage(0);setChosen(new Set())}}><option value="">All genders</option><option value="M">M</option><option value="F">F</option><option value="unspecified">Not specified</option><option value="both">Needs review (M / F)</option></select><select aria-label="Sort players" value={sort} onChange={e=>{setSort(e.target.value);setPage(0)}}><option value="recent">Last seen ↓</option><option value="recent-asc">Last seen ↑</option><option value="name">Name A–Z</option><option value="name-desc">Name Z–A</option><option value="first">First met ↑</option><option value="first-desc">First met ↓</option><option value="uid">UID ↑</option><option value="uid-desc">UID ↓</option></select><button type="button" className={styles.secondary} aria-pressed={advanced} onClick={()=>setAdvanced(v=>!v)}><SlidersHorizontal size={15}/> Filters</button></div>
    {advanced&&<div className={styles.advancedTools}><select aria-label="Date filter" value={dateFilter} onChange={e=>{setDateFilter(e.target.value);setPage(0);setChosen(new Set())}}><option value="">Any date</option><option value="dated">Dated</option><option value="undated">Undated</option></select><select aria-label="Tag filter" value={tagFilter} onChange={e=>{setTagFilter(e.target.value);setPage(0);setChosen(new Set())}}><option value="">All tags</option>{facets.tags.filter(v=>!isGenderTag(v)).map(v=><option key={v}>{v}</option>)}</select><select aria-label="Origin filter" value={originFilter} onChange={e=>{setOriginFilter(e.target.value);setPage(0);setChosen(new Set())}}><option value="">All origins</option>{facets.origins.map(v=><option key={v}>{v}</option>)}</select><select aria-label="Relationship filter" value={relFilter} onChange={e=>{setRelFilter(e.target.value);setPage(0);setChosen(new Set())}}><option value="">All relationships</option>{facets.rels.map(v=><option key={v} value={v}>{relationshipLabel(v)}</option>)}</select><button type="button" className={styles.secondary} onClick={resetFilters}>Reset</button></div>}
    <div className={styles.advancedTools}><label className={styles.checkLabel}><input type="checkbox" checked={includeNotes} onChange={e=>{setIncludeNotes(e.target.checked);setNoteSearch({query:"",uids:new Set()})}}/> Search notes</label><button type="button" className={styles.secondary} aria-pressed={selectMode} onClick={()=>{setSelectMode(v=>!v);setChosen(new Set());setQuickMode(false);setBulkOp("tag-add");setBulkValue("")}}>{selectMode?"Cancel selection":"Select"}</button>{view!=="archived"&&<button type="button" className={styles.secondary} aria-pressed={quickMode} onClick={()=>{setQuickMode(v=>!v);setSelectMode(false);setChosen(new Set());setBulkOp("tag-toggle");setBulkValue("")}}>{quickMode?"Done tagging":"Quick tag"}</button>}{view==="archived"&&<span className={styles.muted}>{archiveCount} archived players</span>}</div>
    {selectMode&&<div className={styles.advancedTools}><label className={styles.checkLabel}><input type="checkbox" aria-label="Select all players on this page" checked={allChosen} disabled={!pagePlayers.length} ref={el=>{if(el)el.indeterminate=displayedChosen.length>0&&!allChosen;}} onChange={()=>setChosen(allChosen?new Set():new Set(pagePlayers.map(p=>p.uid)))}/> {displayedChosen.length} selected · select this page</label>{view==="archived"?<button type="button" className={styles.secondary} disabled={!displayedChosen.length||blocked} onClick={()=>void submitBulk("restore")}>Restore selected</button>:<><button type="button" className={styles.secondary} disabled={!displayedChosen.length||blocked} onClick={()=>void submitBulk(displayedChosen.every(p=>p.starred)?"unstar":"star")}><Star size={14}/> Star / unstar</button><button type="button" className={styles.secondary} disabled={!displayedChosen.length||blocked} onClick={()=>void submitBulk("archive")}><Archive size={14}/> Archive selected</button></>}</div>}
    {(quickMode||selectMode&&view!=="archived")&&<div className={styles.advancedTools}><div className={styles.bulkOperationPicker}><TagPicker label="Bulk operation" recentKey="bulk-operation" options={quickMode?["tag-toggle","gender","relationship-toggle"]:["tag-add","gender","relationship","origin","category-add"]} selected={[bulkOp]} labels={bulkOperationLabels} onSelect={v=>{if(v!==bulkOp){setBulkOp(v as BatchOperation);setBulkValue("")}}} disabled={blocked}/></div>{bulkOp==="category-add"?<div className={styles.bulkChoicePicker}><TagPicker label="Category" recentKey="bulk-category" placeholder="Choose category" options={state.categories.map(c=>c.id)} selected={bulkValue?[bulkValue]:[]} labels={Object.fromEntries(state.categories.map(c=>[c.id,c.label]))} onSelect={setBulkValue} disabled={blocked}/></div>:bulkOp==="gender"?<div className={styles.bulkGenderPicker}><TagPicker label="Set gender" recentKey="bulk-gender" placeholder="Choose gender" options={["M","F","clear"]} selected={bulkValue?[bulkValue]:[]} labels={genderLabels} onSelect={setBulkValue} disabled={blocked}/></div>:bulkOp.startsWith("tag")?<div className={styles.bulkTagPicker}><TagPicker key={bulkOp} label="Choose batch tag" recentKey="tags" options={tagOptions} selected={bulkValue?[bulkValue]:[]} onSelect={setBulkValue} onCreate={setBulkValue} disabled={blocked}/></div>:<div className={styles.bulkChoicePicker}><TagPicker key={bulkOp} label={bulkOp==="origin"?"Choose origin":"Choose relationship"} recentKey={bulkOp==="origin"?"origin":"relationship"} placeholder={bulkOp==="origin"?"Choose origin":"Choose relationship"} options={bulkOp==="origin"?originOptions:relationshipChoices(bulkValue,relationshipOptions)} selected={bulkValue?[bulkValue]:[]} labels={bulkOp==="origin"?{}:Object.fromEntries(relationshipChoices(bulkValue,relationshipOptions).map(v=>[v,relationshipLabel(v)]))} onSelect={setBulkValue} onCreate={setBulkValue} customValue disabled={blocked}/></div>}{quickMode?<span className={styles.muted}>Apply to rows using ✓</span>:<button type="button" className={styles.primary} disabled={!displayedChosen.length||!bulkValue.trim()||blocked} onClick={()=>void submitBulk(bulkOp,bulkValue.trim())}>{displayedChosen.length?`Apply to ${displayedChosen.length}`:"Apply"}</button>}</div>}<div className={styles.filterLine}><div className={styles.filters}>{tabs.map(([id,label,count])=><button key={id} type="button" aria-pressed={id===filter} className={id===filter?styles.activeFilter:""} onClick={()=>{setFilter(id);setPage(0);setChosen(new Set())}}>{label} <small>{count}</small></button>)}</div><span className={styles.registryCount}>{display.length.toLocaleString("en-IN")} results{noteSearchPending?" · Searching notes…":includeNotes&&normalizedQuery&&(normalizedQuery.length>300||noteSearch.query===normalizedQuery&&noteSearch.error)?" · Note search unavailable":""}</span></div><div className={styles.table}><div className={styles.tableHead}><span>Player</span><span className={styles.uidColumn}>UID</span><span>Relationship</span><span className={styles.originColumn}>Origin</span><span className={styles.dateColumn}>Last seen</span><span/></div>{pagePlayers.map(p=><div className={styles.row+(p.uid===selected?" "+styles.selected:"")} key={p.uid}><div className={styles.person}>{selectMode&&<input type="checkbox" aria-label={"Select "+p.name} checked={chosenPageKey===pageKey&&chosen.has(p.uid)} onChange={()=>toggleChosen(p.uid)}/>}<button type="button" className={styles.avatarButton} tabIndex={-1} aria-label={"Open "+p.name} onClick={()=>select(p.uid)}><Avatar name={p.name}/></button><span className={styles.personText}><button type="button" className={styles.personName} data-player-uid={p.uid} aria-current={p.uid===selected?"true":undefined} onClick={()=>select(p.uid)}><b>{p.name}</b></button>{(p.nickname.trim()||p.origin.trim())&&<span className={styles.playerListMeta}>{p.nickname.trim()&&<span className={styles.rowNickname} title={"Nickname: "+pipeValues(p.nickname).join(", ")}>{pipeValues(p.nickname).join(", ")}</span>}{p.origin.trim()&&<span className={styles.rowOrigin} title={"Origin: "+p.origin}>{p.origin}</span>}</span>}<UIDCopy uid={p.uid} onCopy={copyUid} className={styles.inlineUid}/></span></div><UIDCopy uid={p.uid} onCopy={copyUid} className={styles.uidColumn}/><Badge relationship={p.relationship}/><span className={styles.originColumn} title={p.origin||undefined}>{p.origin||"—"}</span><span className={styles.dateColumn}>{formatDate(latestEncounter(p))}</span>{quickMode?<button type="button" className={styles.icon} aria-label={"Apply quick change to "+p.name} disabled={!bulkValue.trim()||blocked} onClick={()=>void batch(bulkOp,[p.uid],bulkValue.trim())}><Check size={16}/></button>:view==="archived"?<button type="button" className={styles.icon} aria-label={"Restore "+p.name} disabled={blocked} onClick={()=>void batch("restore",[p.uid])}><RotateCcw size={16}/></button>:<button type="button" onClick={()=>star(p.uid)} aria-label={(p.starred?"Unstar ":"Star ")+p.name} className={styles.star+(p.starred?" "+styles.starred:"")}><Star size={17}/></button>}</div>)}{!display.length&&<div className={styles.empty}>{activeCategory&&!base.length?"No players in this category.":base.length?(noteSearchPending?"Searching notes…":"No matching players."):"No players yet."}{!base.length&&!activeCategory&&view==="players"&&<button type="button" className={styles.secondary} onClick={()=>setAdding(true)}><Plus size={15}/> Add your first player</button>}</div>}<Pager total={display.length} page={current} setPage={setPage} pageSize={pageSize}/></div></section>
    <ProfileResize workspaceRef={workspaceRef}/>
    {player?.detailsLoaded===false?<section className={styles.profile}><button type="button" className={styles.back} onClick={()=>setMobileProfile(false)}><ArrowLeft size={16}/> Players</button><div className={styles.profileHead}><Avatar name={player.name} large/><div className={styles.profileIdentity}><h2>{player.name}</h2><div className={styles.meta}><UIDCopy uid={player.uid} onCopy={copyUid}/><Badge relationship={player.relationship}/></div></div><button type="button" aria-label={player.starred?"Unstar player":"Star player"} className={styles.star+(player.starred?" "+styles.starred:"")} onClick={()=>star(player.uid)} disabled={!!player.archivedAt||blocked}><Star size={18}/></button></div><div className={styles.stats}><div><small>First met</small><b>{formatDate(player.firstEncounter)}</b></div><div><small>Last seen</small><b>{formatDate(latestEncounter(player))}</b></div></div><button type="button" className={styles.secondary} disabled={blocked} onClick={()=>void batch(player.archivedAt?"restore":"archive",[player.uid])}>{player.archivedAt?"Restore player":"Archive player"}</button>{profileLoading(player.uid)}</section>:player?<Profile key={player.uid} player={player} history={playerHistory} categories={state.categories} tagOptions={tagOptions} relationshipOptions={relationshipOptions} originOptions={originOptions} friendStatusOptions={friendStatusOptions} onCategoryAction={categoryAction} busy={blocked} pendingSave={save.pending.some(item=>actionTouchesPlayer(item.action,player.uid))||!!player.archivedAt&&(saving||syncing)} onCopy={copyUid} onBack={()=>setMobileProfile(false)} onStar={()=>star(player.uid)} onArchive={()=>void batch(player.archivedAt?"restore":"archive",[player.uid])} onPermanentDelete={permanentlyDelete} onEncounterChange={(record,operation,occurredAt)=>apply({type:"encounter-change",uid:player.uid,id:record.id,previous:record.occurredAt,operation,occurredAt,timestamp:now()},operation==="edit"?"Encounter edited":"Encounter removed")} onSave={patch=>apply({type:"edit",uid:player.uid,patch,timestamp:now()},"Changes saved")} onEncounter={timestamp=>{void apply({type:"encounter",uid:player.uid,timestamp:timestamp??now(),manual:!!timestamp},"Encounter logged")}}/>:<section className={styles.profile+" "+styles.blankProfile}><UsersRound size={30}/><p>Select a player to view their profile.</p></section>}</div>}
    {view==="sharing"&&live&&<FriendAccessManager load={live.loadSharing} mutate={live.changeSharing}/>}
    {view==="categories"&&<CategoryManager categories={state.categories} players={activePlayers} onAction={categoryAction} onOpen={openCategory} busy={blocked}/>}
    {view==="activity"&&<section className={styles.single}><div className={styles.heading}><p>Recent archive changes</p></div>{state.activityLoaded===false?<div className={styles.empty} role="status">{activityError?<><p>{activityError}</p><button type="button" className={styles.secondary} onClick={()=>setRetryActivity(n=>n+1)}>Retry activity</button></>:<p>Loading activity…</p>}</div>:<EventList items={state.history.map(h=>({...h,message:h.name+" · "+h.message}))}/> }</section>}
    {view==="lookup"&&<section className={styles.single}><div className={styles.lookup}><Sparkles size={36}/><h1>Celestial Archive</h1><p className={styles.muted}>Find a traveler by UID</p><label className={styles.search}><Search size={16}/><input aria-label="Player UID" placeholder="Enter UID" inputMode="numeric" value={lookup} onChange={e=>setLookup(e.target.value.replace(/\D/g,""))}/></label>{!lookup?<p className={styles.muted}>{live?"Enter a recorded UID":"Try 880123456"}</p>:lookupPlayer?<div className={styles.result}><div className={styles.person}><Avatar name={lookupPlayer.name}/><span><b>{lookupPlayer.name}</b><UIDCopy uid={lookupPlayer.uid} onCopy={copyUid}/></span></div><p>First encounter · {formatDate(lookupPlayer.firstEncounter)}</p>{lookupPlayer.detailsLoaded===false?profileLoading(lookupPlayer.uid):lookupPlayer.note&&<p>{lookupPlayer.note}</p>}</div>:<p className={styles.muted}>No traveler found.</p>}</div></section>}
    <footer className={styles.footer}><span>{live?"Staging workspace":"Sample workspace"}</span><div className={styles.footerActions}>{live&&<button type="button" className={styles.refreshAction} disabled={saving||blocked||syncing} onClick={()=>void syncRegistry()} title="Fetch changes from the database" aria-label="Refresh registry"><RefreshCw size={12}/>{syncing?"Refreshing…":"Refresh"}</button>}<span className={styles.connection} role="status" aria-live="polite"><i data-connected={!!live&&!blocked&&!saving} data-saving={saving} aria-hidden="true"/>{blocked?"Save paused":saving?"Saving "+save.pending.length+(save.pending.length===1?" change…":" changes…"):live?"All changes saved":"Local demo"}</span></div></footer></main></div>
    {adding&&<AddPlayer players={state.players} onClose={()=>setAdding(false)} onSelect={select} onAdd={async(uid,name,relationship)=>{if(await apply({type:"add",uid,name,relationship,timestamp:now()},"Player added")){setView("players");setQuery("");setCategoryFilter("");setFilter("all");setPage(0);select(uid)}}}/>}
    {failure&&<div role="alert" className={styles.toast}><span>{failure}</span><button type="button" aria-label="Dismiss error" onClick={()=>setFailure("")}><X size={16}/></button></div>}
    {toast&&!failure&&<div role="status" className={styles.toast}><Check size={16}/>{toast}</div>}
  </div>;
}
