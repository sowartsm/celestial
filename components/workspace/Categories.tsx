"use client";

import { useMemo, useState, useRef, type FormEvent } from "react";
import { Folder, Plus, Pencil, Trash2, ChevronRight, X, Check } from "lucide-react";
import { categoryLabelTaken, type Category, type CategoryAction, type Player } from "@/lib/workspace/model";
import styles from "./workspace.module.css";

type ActionProps={categories:Category[];onAction:(action:CategoryAction)=>Promise<boolean>;busy:boolean};
const now=()=>new Date().toISOString();
function categoryId(){
  return "cat-"+(globalThis.crypto?.randomUUID?.()??(Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,12)));
}

export function CategoryManager({categories,players,onAction,onOpen,busy}:ActionProps&{players:Player[];onOpen:(id:string)=>void}){
  const [label,setLabel]=useState("");
  const [memberUid,setMemberUid]=useState<Record<string,string>>({});
  const [editing,setEditing]=useState<string|null>(null);
  const [rename,setRename]=useState("");
  const [remove,setRemove]=useState<string|null>(null);
  const [error,setError]=useState("");
  const [pending,setPending]=useState(false);
  const lock=useRef(false);
  const playerSet=useMemo(()=>new Set(players.map(p=>p.uid)),[players]);
  const disabled=busy||pending;
  async function submit(action:CategoryAction){
    if(lock.current||busy)return false;
    lock.current=true;setPending(true);setError("");
    try{return await onAction(action)}finally{lock.current=false;setPending(false)}
  }
  async function create(event:FormEvent){
    event.preventDefault();
    const value=label.trim();
    if(!value||value.length>80){setError("Enter a category name.");return;}
    if(categoryLabelTaken(categories,value)){setError("That category name already exists.");return;}
    if(await submit({type:"category-create",id:categoryId(),label:value,timestamp:now()}))setLabel("");
  }
  async function saveRename(event:FormEvent,id:string){
    event.preventDefault();
    const value=rename.trim();
    if(!value||value.length>80){setError("Enter a category name.");return;}
    if(categoryLabelTaken(categories,value,id)){setError("That category name already exists.");return;}
    if(await submit({type:"category-rename",id,label:value,timestamp:now()}))setEditing(null);
  }

  return <section className={styles.single}>
    <div className={styles.categoryManager}>
      <form className={styles.categoryCreate} onSubmit={create}>
        <label className={styles.field}><span>New category</span><input maxLength={80} placeholder="e.g. Domain runs" value={label} onChange={e=>{setLabel(e.target.value);setError("")}}/></label>
        <button type="submit" className={styles.primary} disabled={disabled||!label.trim()}><Plus size={16}/> Create</button>
      </form>
      {error&&<p role="alert" className={styles.error}>{error}</p>}
      <div className={styles.categoryList}>
        {categories.length===0&&<div className={styles.empty}><Folder size={26}/> No custom categories yet.</div>}
        {categories.map(category=><div className={styles.categoryItem} key={category.id}>
          {editing===category.id?<form className={styles.categoryEdit} onSubmit={event=>saveRename(event,category.id)}><label className={styles.field}><span>Category name</span><input autoFocus maxLength={80} value={rename} onChange={e=>{setRename(e.target.value);setError("")}}/></label><button type="submit" className={styles.primary} disabled={disabled||!rename.trim()}><Check size={15}/> Save</button><button type="button" className={styles.secondary} disabled={disabled} onClick={()=>{setEditing(null);setError("")}}>Cancel</button></form>:<>
            <button type="button" className={styles.categoryOpen} onClick={()=>onOpen(category.id)} disabled={disabled}><span className={styles.categoryIcon}><Folder size={18}/></span><span><b>{category.label}</b><small>{category.uids.filter(uid=>playerSet.has(uid)).length} players</small></span><ChevronRight size={17}/></button>
            <div className={styles.actions}><button type="button" className={styles.icon} title="Rename category" aria-label={"Rename "+category.label} disabled={disabled} onClick={()=>{setRename(category.label);setEditing(category.id);setRemove(null);setError("")}}><Pencil size={16}/></button><button type="button" className={styles.icon} title="Delete category" aria-label={"Delete "+category.label} disabled={disabled} onClick={()=>{setRemove(category.id);setError("")}}><Trash2 size={16}/></button></div>
          </>}
          {editing!==category.id&&<details className={styles.categoryMemberDetails}><summary>Manage members</summary><div className={styles.advancedTools}><input className={styles.bulkInput} aria-label={"UID to add to "+category.label} inputMode="numeric" value={memberUid[category.id]??""} onChange={e=>setMemberUid(current=>({...current,[category.id]:e.target.value.replace(/\D/g,"")}))} placeholder="Player UID"/><button type="button" className={styles.secondary} disabled={disabled||!playerSet.has(memberUid[category.id]??"")||category.uids.includes(memberUid[category.id]??"")} onClick={async()=>{if(await submit({type:"category-member",id:category.id,uid:memberUid[category.id],member:true,timestamp:now()}))setMemberUid(current=>({...current,[category.id]:""}))}}>Add</button></div><div className={styles.categoryChips}>{category.uids.filter(uid=>playerSet.has(uid)).map(uid=><span key={uid} className={styles.categoryChip}>{players.find(p=>p.uid===uid)?.name||uid}<button type="button" disabled={disabled} aria-label={"Remove "+uid} onClick={()=>void submit({type:"category-member",id:category.id,uid,member:false,timestamp:now()})}><X size={13}/></button></span>)}</div></details>}
          {remove===category.id&&<div className={styles.categoryConfirm}><p>Delete “{category.label}”? No player records will be deleted.</p><div className={styles.actions}><button type="button" className={styles.secondary} disabled={disabled} onClick={()=>setRemove(null)}>Cancel</button><button type="button" className={styles.danger} disabled={disabled} onClick={async()=>{if(await submit({type:"category-delete",id:category.id,timestamp:now()}))setRemove(null)}}>Delete category</button></div></div>}
        </div>)}
      </div>
    </div>
  </section>;
}

export function CategoryMembership({categories,uid,onAction,busy}:ActionProps&{uid:string}){
  const assigned=categories.filter(c=>c.uids.includes(uid));
  const available=categories.filter(c=>!c.uids.includes(uid));
  return <section className={styles.summarySection}>
    <div className={styles.sectionHead}><h3>Categories</h3></div>
    {assigned.length>0?<div className={styles.categoryChips}>{assigned.map(c=><span key={c.id} className={styles.categoryChip}><span>{c.label}</span><button type="button" disabled={busy} title={"Remove from "+c.label} aria-label={"Remove from "+c.label} onClick={()=>void onAction({type:"category-member",id:c.id,uid,member:false,timestamp:now()})}><X size={13}/></button></span>)}</div>:<p className={styles.notePreview}>Not in a custom category.</p>}
    {available.length>0&&<label className={styles.field}><span className={styles.visuallyHidden}>Add player to category</span><select aria-label="Add player to category" className={styles.categoryAdd} value="" disabled={busy} onChange={e=>{if(e.target.value)void onAction({type:"category-member",id:e.target.value,uid,member:true,timestamp:now()})}}><option value="">+ Add to category</option>{available.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></label>}
  </section>;
}
