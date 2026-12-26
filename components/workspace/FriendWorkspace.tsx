"use client";
import {useEffect,useMemo,useState} from "react";
import {Sparkles,Search,LogOut,Sun,Moon,RefreshCw,Copy,ArrowLeft,ChevronLeft,ChevronRight,UsersRound} from "lucide-react";
import {filterFriendEntries,formatFirstMet,compareFirstMet,type FriendDirectory,type FriendProfile} from "@/lib/workspace/friendAccess";
import {useWorkspaceTheme} from "./useWorkspaceTheme";
import {copyText} from "./interactions";
import styles from "./workspace.module.css";
export default function FriendWorkspace({initial,loadDirectory,loadProfile,searchNotes,signOut}:{initial:FriendDirectory;loadDirectory:()=>Promise<FriendDirectory>;loadProfile:(uid:string)=>Promise<FriendProfile>;searchNotes:(query:string)=>Promise<string[]>;signOut:()=>void}){
  const [theme,toggleTheme]=useWorkspaceTheme();
  const [directory,setDirectory]=useState(initial.players);
  const [sort,setSort]=useState("name");const [query,setQuery]=useState("");const [selected,setSelected]=useState("");
  const [profile,setProfile]=useState<FriendProfile|null>(null);const [error,setError]=useState("");
  const [loading,setLoading]=useState(false);const [refreshing,setRefreshing]=useState(false);const [page,setPage]=useState(0);
  const [epoch,setEpoch]=useState(0);const [copied,setCopied]=useState(false);
  const [includeNotes,setIncludeNotes]=useState(false);
  const [noteSearch,setNoteSearch]=useState<{query:string;epoch:number;uids:Set<string>;error?:boolean}>({query:"",epoch:-1,uids:new Set()});
  const normalizedQuery=query.trim().toLowerCase();
  const currentNoteSearch=noteSearch.query===normalizedQuery&&noteSearch.epoch===epoch;
  const notePending=includeNotes&&!!normalizedQuery&&normalizedQuery.length<=300&&!refreshing&&!currentNoteSearch;
  const noteError=includeNotes&&!!normalizedQuery&&(normalizedQuery.length>300||currentNoteSearch&&noteSearch.error);
  useEffect(()=>{
    if(!includeNotes||!normalizedQuery||normalizedQuery.length>300||refreshing)return;
    let active=true;
    const timer=window.setTimeout(()=>{void searchNotes(normalizedQuery).then(uids=>{
      if(active)setNoteSearch({query:normalizedQuery,epoch,uids:new Set(uids)});
    }).catch(()=>{if(active)setNoteSearch({query:normalizedQuery,epoch,uids:new Set(),error:true})});},300);
    return()=>{active=false;window.clearTimeout(timer)};
  },[includeNotes,normalizedQuery,epoch,refreshing,searchNotes]);
  const display=useMemo(()=>{
    const direct=filterFriendEntries(directory,query);
    const directUids=new Set(direct.map(p=>p.uid));
    const matches=includeNotes&&currentNoteSearch&&normalizedQuery&&!noteSearch.error?
      directory.filter(p=>directUids.has(p.uid)||noteSearch.uids.has(p.uid)):direct;
    return matches.sort((a,b)=>sort==="first"?compareFirstMet(a,b):sort==="first-desc"?compareFirstMet(a,b,false):sort==="uid"?a.uid.localeCompare(b.uid,"en",{numeric:true}):sort==="name-desc"?b.name.localeCompare(a.name):a.name.localeCompare(b.name));},[directory,query,sort,includeNotes,currentNoteSearch,normalizedQuery,noteSearch]);
  const pages=Math.max(1,Math.ceil(display.length/12)),current=Math.min(page,pages-1);
  useEffect(()=>{
    setProfile(null);if(!selected)return;setError("");
    let active=true;setLoading(true);
    void loadProfile(selected).then(p=>{if(active)setProfile(p)}).catch(e=>{if(active){setError(e instanceof Error?e.message:"Unable to open profile.");setProfile(null)}}).finally(()=>{if(active)setLoading(false)});
    return()=>{active=false};
  },[selected,epoch,loadProfile]);
  function open(uid:string){if(uid===selected)return;setProfile(null);setSelected(uid);setCopied(false);}
  async function refresh(){
    if(refreshing)return;setRefreshing(true);setError("");setProfile(null);setSelected("");setLoading(false);
    try{const next=await loadDirectory();setDirectory(next.players);setEpoch(n=>n+1);}
    catch(e){setDirectory([]);setSelected("");setLoading(false);setError(e instanceof Error?e.message:"Unable to refresh players.");}
    finally{setRefreshing(false);}
  }
  async function copy(uid:string){try{await copyText(uid);setCopied(true)}catch{setError("Clipboard unavailable. Select and copy the UID.")}}
  return <main className={styles.root+" "+styles.friendRoot} data-theme={theme}>
    <header className={styles.top}><div className={styles.brand}><Sparkles size={20}/><b>Celestial</b><span>Friend access</span></div><div className={styles.actions}><button className={styles.icon} type="button" aria-label="Refresh players" title="Refresh players" disabled={refreshing} onClick={()=>void refresh()}><RefreshCw size={17}/></button><button className={styles.icon} type="button" aria-label="Switch theme" onClick={toggleTheme}>{theme==="dark"?<Sun size={17}/>:<Moon size={17}/>}</button><button className={styles.secondary} type="button" onClick={signOut}><LogOut size={15}/> Sign out</button></div></header>
    <div className={styles.friendWorkspace+(selected?" "+styles.friendSelected:"")}>
      <section className={styles.friendDirectory}><div className={styles.sectionHead}><h2>Players</h2><small aria-live="polite">{display.length} results{notePending?" · Searching notes…":""}</small></div><label className={styles.search}><Search size={16}/><input aria-label="Search players" value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}} placeholder={includeNotes?"Search UID, name, nickname, notes…":"Search UID, name, nickname…"}/></label><div className={styles.advancedTools}><label className={styles.checkLabel}><input type="checkbox" checked={includeNotes} onChange={e=>{setIncludeNotes(e.target.checked);setNoteSearch({query:"",epoch:-1,uids:new Set()});setPage(0)}}/> Search notes</label><select aria-label="Sort players" value={sort} onChange={e=>{setSort(e.target.value);setPage(0)}}><option value="name">Name A–Z</option><option value="name-desc">Name Z–A</option><option value="uid">UID</option><option value="first">First met ↑</option><option value="first-desc">First met ↓</option></select></div>
      {noteError&&<p className={styles.error} role="alert">{normalizedQuery.length>300?"Note search supports up to 300 characters.":"Note search unavailable. Refresh and try again."}</p>}
      {refreshing?<p className={styles.muted}>Refreshing…</p>:!display.length?<p className={styles.empty}>{notePending?"Searching notes…":directory.length?"No matching players.":"No active players."}</p>:<div className={styles.friendRows}>{display.slice(current*12,(current+1)*12).map(p=><button key={p.uid} type="button" className={styles.friendRow+(selected===p.uid?" "+styles.friendRowSelected:"")} onClick={()=>open(p.uid)}><span className={styles.avatar}>{p.name.slice(0,2).toUpperCase()}</span><span><b>{p.name||"Unnamed player"}</b><small>{p.uid}{p.nickname?" · "+p.nickname:""}{p.firstMet?" · "+formatFirstMet(p.firstMet):""}</small></span></button>)}</div>}
      {pages>1&&<div className={styles.pager}><span>{current*12+1}–{Math.min((current+1)*12,display.length)} of {display.length}</span><div className={styles.actions}><button type="button" aria-label="Previous page" disabled={current===0} onClick={()=>setPage(current-1)}><ChevronLeft size={16}/></button><span>{current+1} / {pages}</span><button type="button" aria-label="Next page" disabled={current>=pages-1} onClick={()=>setPage(current+1)}><ChevronRight size={16}/></button></div></div>}
      {!selected&&error&&<p role="alert" className={styles.error}>{error}</p>}
      </section>
      <section className={styles.friendDetail}><button type="button" className={styles.friendBack+" "+styles.secondary} onClick={()=>{setSelected("");setProfile(null);setLoading(false)}}><ArrowLeft size={16}/> Players</button>
      {error&&selected?<p role="alert" className={styles.error}>{error}</p>:loading||refreshing?<p className={styles.muted}>Loading profile…</p>:profile?<><div className={styles.profileHead}><span className={styles.avatar+" "+styles.large}>{profile.name.slice(0,2).toUpperCase()}</span><div className={styles.profileIdentity}><h2>{profile.name||"Unnamed player"}</h2><button type="button" className={styles.uidCopy} onClick={()=>void copy(profile.uid)}><code>{profile.uid}</code><Copy size={14}/>{copied?" Copied":""}</button></div></div>
      <dl className={styles.detailGrid}><div><dt>First met</dt><dd>{formatFirstMet(profile.firstMet)}</dd></div><div><dt>Nickname</dt><dd>{profile.nickname||"—"}</dd></div></dl><div className={styles.summarySection}><h3>Public note</h3><p className={styles.friendNote}>{profile.note||"No public note."}</p></div><div className={styles.summarySection}><h3>Friends note</h3><p className={styles.friendNote}>{profile.friendNote||"No friends note."}</p></div></>:<div className={styles.blankProfile}><UsersRound size={30}/><p>Select a player.</p></div>}
      </section>
    </div>
  </main>;
}
