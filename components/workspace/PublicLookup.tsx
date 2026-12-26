"use client";
import {useEffect,useState,useRef,type FormEvent} from "react";
import {Sparkles,Search,Sun,Moon,Copy} from "lucide-react";
import {numericUid,formatFirstMet,type PublicProfile} from "@/lib/workspace/friendAccess";
import {useWorkspaceTheme} from "./useWorkspaceTheme";
import {copyText} from "./interactions";
import styles from "./workspace.module.css";
import InstallAppButton from "./InstallAppButton";
import {hasRememberedSession,launchedAsApp} from "@/lib/workspace/rememberSession";
export default function PublicLookup(){
  const [theme,toggleTheme]=useWorkspaceTheme();const [uid,setUid]=useState("");
  const [profile,setProfile]=useState<PublicProfile|null>(null);const [status,setStatus]=useState("");const [busy,setBusy]=useState(false);
  const controller=useRef<AbortController|null>(null);
  const [remembered,setRemembered]=useState(false);
  useEffect(()=>{
    const saved=hasRememberedSession();
    setRemembered(saved);
    if(saved&&launchedAsApp()&&new URLSearchParams(window.location.search).get("public")!=="1")window.location.replace("/workspace/connect");
  },[]);
  async function lookup(event:FormEvent){
    event.preventDefault();if(!numericUid(uid))return;
    controller.current?.abort();const request=new AbortController();controller.current=request;
    setBusy(true);setStatus("");setProfile(null);
    try{
      const response=await fetch("/api/staging/public?uid="+encodeURIComponent(uid),{cache:"no-store",signal:request.signal});
      const data=await response.json();if(!response.ok)throw new Error(data.error||"Lookup unavailable.");
      if(!request.signal.aborted){setProfile(data.player??null);if(!data.player)setStatus("No player found.");}
    }catch(e){if(!request.signal.aborted)setStatus(e instanceof Error?e.message:"Lookup unavailable.");}
    finally{if(!request.signal.aborted)setBusy(false)}
  }
  return <main className={styles.root+" "+styles.publicRoot} data-theme={theme}>
    <header className={styles.top}><div className={styles.brand}><Sparkles size={20}/><b>Celestial</b></div><div className={styles.actions}><InstallAppButton/><button type="button" className={styles.icon} aria-label="Switch theme" onClick={toggleTheme}>{theme==="dark"?<Sun size={18}/>:<Moon size={18}/>}</button><a className={styles.secondary} href="/workspace/connect">{remembered?"Open workspace":"Sign in"}</a></div></header>
    <section className={styles.publicSearch}><form className={styles.publicSearchForm} onSubmit={lookup}><label className={styles.search}><Search size={18}/><input autoFocus inputMode="numeric" aria-label="Player UID" value={uid} maxLength={32} placeholder="Enter player UID" onChange={e=>{controller.current?.abort();setBusy(false);setProfile(null);setStatus("");setUid(e.target.value.replace(/\D/g,""))}}/></label><button type="submit" className={styles.primary} disabled={busy||!numericUid(uid)}>{busy?"Searching…":"Search"}</button></form>
      {status&&<p className={styles.muted} role="status">{status}</p>}
      {profile&&<div className={styles.friendDetail+" "+styles.publicResult}><div className={styles.profileHead}><span className={styles.avatar+" "+styles.large}>{profile.name.slice(0,2).toUpperCase()}</span><div className={styles.profileIdentity}><h2>{profile.name||"Unnamed player"}</h2><button className={styles.uidCopy} type="button" aria-label="Copy UID" onClick={()=>void copyText(profile.uid).catch(()=>setStatus("Copy the UID manually."))}><code>{profile.uid}</code><Copy size={13}/></button></div></div><dl className={styles.detailGrid}><div><dt>First met</dt><dd>{formatFirstMet(profile.firstMet)}</dd></div></dl>{profile.note&&<section className={styles.summarySection}><h3>Public note</h3><p className={styles.friendNote}>{profile.note}</p></section>}</div>}
    </section>
  </main>;
}
