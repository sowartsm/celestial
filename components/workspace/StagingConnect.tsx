"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Database, LockKeyhole, Sparkles } from "lucide-react";
import dynamic from "next/dynamic";
import {authFailureStatus} from "@/lib/workspace/authStatus";
import type {FriendDirectory,FriendProfile,FriendAccount,SharingAction} from "@/lib/workspace/friendAccess";
class RequestError extends Error{constructor(message:string,readonly status:number){super(message)}}
import type { Action, WorkspaceState } from "@/lib/workspace/model";
import type { WorkspaceDelta } from "@/lib/workspace/delta";
import styles from "./workspace.module.css";
import { useWorkspaceTheme } from "./useWorkspaceTheme";
import {canRememberSession,hasRememberedSession,clearRememberedSession,rememberedSessionKey} from "@/lib/workspace/rememberSession";

const loadingWorkspace=()=> <main className={styles.root}><p role="status" className={styles.muted}>Loading workspace…</p></main>;
const Workspace=dynamic(()=>import("./Workspace"),{loading:loadingWorkspace});
const FriendWorkspace=dynamic(()=>import("./FriendWorkspace"),{loading:loadingWorkspace});

const url = process.env.NEXT_PUBLIC_CELESTIAL_STAGING_URL;
const key = process.env.NEXT_PUBLIC_CELESTIAL_STAGING_PUBLISHABLE_KEY;

export default function StagingConnect() {
  const client = useRef<SupabaseClient | null>(null);
  const [workspace,setWorkspace]=useState<WorkspaceState|null>(null);
  const [friend,setFriend]=useState<FriendDirectory|null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [opening,setOpening]=useState(false);
  const [theme,toggleTheme] = useWorkspaceTheme();

  const [remember,setRemember]=useState(true);
  const [rememberAvailable,setRememberAvailable]=useState(false);
  const [checkingSession,setCheckingSession]=useState(true);
  const [restoreFailed,setRestoreFailed]=useState(false);
  const subscription=useRef<{unsubscribe:()=>void}|null>(null);
  const persistence=useRef(false);
  const authEpoch=useRef(0);
  const reads=useRef(new Set<AbortController>());
  function cancelReads(){reads.current.forEach(controller=>controller.abort());reads.current.clear();}

  function getClient(persist:boolean){
    if(client.current&&persistence.current===persist)return client.current;
    if(!url||!key)throw new Error("Add the staging URL and publishable key to .env.local, then restart Next.js.");
    subscription.current?.unsubscribe();
    if(client.current)void client.current.auth.stopAutoRefresh();
    const next=createClient(url,key,{auth:{
      persistSession:persist, autoRefreshToken:true,detectSessionInUrl:false,
      storageKey:persist?rememberedSessionKey:rememberedSessionKey+":tab"
    }});
    client.current=next;persistence.current=persist;
    subscription.current=next.auth.onAuthStateChange(event=>{
      if(event==="SIGNED_OUT"&&client.current===next){
        authEpoch.current++;
        cancelReads();
        if(persist)clearRememberedSession();
        setWorkspace(null);setFriend(null);setRestoreFailed(false);
      }
    }).data.subscription;
    return next;
  }

  // Session persistence never grants a role: each launch verifies the token and
  // current membership through the existing server-side directory endpoints.
  async function openWorkspace(accessToken:string){
    setOpening(true);
    const epoch=authEpoch.current;
    const checkCurrent=()=>{if(epoch!==authEpoch.current)throw new RequestError("Session changed.",401)};
    const initial=await requestData("?bootstrap=1",undefined,accessToken) as WorkspaceState|FriendDirectory;
    checkCurrent();
    if(!initial||typeof initial!=="object")throw new Error("Invalid workspace response.");
    if("role" in initial&&initial.role==="friend"&&Array.isArray(initial.players)){
      setFriend(initial);setWorkspace(null);
    }else if("categories" in initial&&Array.isArray(initial.players)&&Array.isArray(initial.categories)&&Array.isArray(initial.history)){
      setWorkspace(initial);setFriend(null);
    }else throw new Error("Invalid workspace response.");
  }

  async function restoreSession(){
    setCheckingSession(true);setBusy(true);setError("");setRestoreFailed(false);
    try{
      if(!hasRememberedSession())return;
      const auth=getClient(true).auth;
      const {data,error}=await auth.getSession();
      if(error)throw new RequestError(error.message,authFailureStatus(error));
      if(!data.session){clearRememberedSession();return;}
      await openWorkspace(data.session.access_token);
    }catch(e){
      // Expired/revoked identities must sign in again. Temporary network errors
      // keep the local session and offer a retry, not a destructive logout.
      const status=typeof e==="object"&&e!==null&&"status" in e?e.status:undefined;
      if(status===401||status===403||!hasRememberedSession()){
        await client.current?.auth.signOut({scope:"local"}).catch(()=>{});
        clearRememberedSession();
        setError("Saved session expired or access was revoked. Sign in again.");
      }else{
        setRestoreFailed(true);
        setError("Could not restore your session. Retry or forget the saved sign-in.");
      }
    }finally{setCheckingSession(false);setBusy(false);setOpening(false);}
  }

  useEffect(()=>{
    setRememberAvailable(canRememberSession());
    // Schedule once so React's development Strict Mode cleanup does not create
    // two auth clients and race to refresh the same saved session.
    const timer=window.setTimeout(()=>void restoreSession(),0);
    return ()=>{
      window.clearTimeout(timer);
      subscription.current?.unsubscribe();
      authEpoch.current++;
      cancelReads();
      if(client.current)void client.current.auth.stopAutoRefresh();
      client.current=null;
    };
  },[]);

  async function connect(event: FormEvent) {
    event.preventDefault();
    if (busy||checkingSession||restoreFailed) return;
    if (!url || !key) { setError("Add the staging URL and publishable key to .env.local, then restart Next.js."); return; }
    setBusy(true); setError("");
    try {
      const persist=remember&&canRememberSession();
      if(!persist)clearRememberedSession();
      const auth = await getClient(persist).auth.signInWithPassword({ email: email.trim(), password });
      setPassword("");
      if (auth.error || !auth.data.session) { setError("Sign-in failed. Check your staging account credentials."); return; }
      await openWorkspace(auth.data.session.access_token);
    } catch(e) {
      setPassword("");
      setError(e instanceof Error?e.message:"Unable to open the staging workspace.");
      const status=e instanceof RequestError?e.status:undefined;
      if(status===401||status===403||!hasRememberedSession()){
        await client.current?.auth.signOut({ scope: "local" }).catch(() => {});
        clearRememberedSession();
      }else{
        setRestoreFailed(true);
        setError("Signed in, but the workspace could not load. Retry without entering your password again.");
      }
    } finally { setBusy(false);setOpening(false); }
  }
  async function signOut() {
    authEpoch.current++;
    cancelReads();
    setWorkspace(null);setFriend(null);
    setBusy(true);
    try{await client.current?.auth.signOut({ scope: "local" }).catch(() => {});}
    finally{
      subscription.current?.unsubscribe();subscription.current=null;
      if(client.current)void client.current.auth.stopAutoRefresh();
      client.current=null;
      clearRememberedSession();
      setWorkspace(null);setFriend(null);setError("");setPassword("");setRestoreFailed(false);setCheckingSession(false);setBusy(false);setOpening(false);
    }
  }

  async function requestData(path="",action?:Action|SharingAction,initialToken?:string,endpoint:"workspace"|"friends"|"sharing"="workspace"):Promise<unknown> {
    const epoch=authEpoch.current;
    const session=initialToken?undefined:await client.current?.auth.getSession();
    if(session?.error)throw new RequestError(session.error.message,authFailureStatus(session.error));
    const accessToken=initialToken??session?.data.session?.access_token;
    if(epoch!==authEpoch.current)throw new RequestError("Session changed.",401);
    if (!accessToken) throw new Error("Session expired. Sign out and sign in again.");
    const controller=new AbortController();
    if(!action)reads.current.add(controller);
    const timer=setTimeout(()=>controller.abort(),25000);
    try {
      const response=await fetch("/api/staging/"+endpoint+path,{
        method:action?"POST":"GET",
        headers:{Authorization:"Bearer "+accessToken, ...(action?{"Content-Type":"application/json"}:{})},
        body:action?JSON.stringify(action):undefined,cache:"no-store",signal:controller.signal
      });
      const data=await response.json();
      if(epoch!==authEpoch.current)throw new RequestError("Session changed.",401);
      if(!response.ok)throw new RequestError(data.error||"Staging request failed.",response.status);
      return data;
    }catch(error){
      if(controller.signal.aborted)throw new Error(action?"Request timed out. Its final database result is not confirmed.":"Loading timed out. Please retry.");
      throw error;
    }finally{clearTimeout(timer);reads.current.delete(controller);}
  }
  async function requestWorkspace(){return await requestData() as WorkspaceState;}
  async function mutateWorkspace(action:Action){return await requestData("",action) as WorkspaceDelta;}
  async function loadPlayer(uid:string){return await requestData("?player="+encodeURIComponent(uid)) as WorkspaceDelta;}
  async function loadActivity(){return await requestData("?activity=1") as WorkspaceDelta;}
  async function searchNotes(query:string){return (await requestData("?search="+encodeURIComponent(query)) as {uids:string[]}).uids;}
  async function searchFriendNotes(query:string){return (await requestData("?search="+encodeURIComponent(query),undefined,undefined,"friends") as {uids:string[]}).uids;}
  async function loadFriendDirectory(){return await requestData("",undefined,undefined,"friends") as FriendDirectory;}
  async function loadFriendProfile(uid:string){return (await requestData("?player="+encodeURIComponent(uid),undefined,undefined,"friends") as {player:FriendProfile}).player;}
  async function loadSharing(){return (await requestData("",undefined,undefined,"sharing") as {friends:FriendAccount[]}).friends;}
  async function changeSharing(action:SharingAction){await requestData("",action,undefined,"sharing");}
  if(friend)return <FriendWorkspace initial={friend} loadDirectory={loadFriendDirectory} loadProfile={loadFriendProfile} searchNotes={searchFriendNotes} signOut={signOut}/>;
  if(workspace)return <Workspace live={{initial:workspace,mutate:mutateWorkspace,reload:requestWorkspace,loadPlayer,loadActivity,searchNotes,signOut,loadSharing,changeSharing}}/>;
  return <main className={styles.root} data-theme={theme}>
    <header className={styles.top}><div className={styles.brand}><Sparkles size={20}/><b>Celestial</b><span>Staging connection</span></div><button type="button" className={styles.secondary} onClick={toggleTheme}>Switch theme</button></header>
    <section className={styles.single}>
      <div className={styles.connectCard}>
        <div className={styles.heading}><h1>Staging access</h1><p>Sign in to your staging workspace.</p></div>
        {checkingSession?<p role="status" className={styles.muted}>Checking saved sign-in…</p>:restoreFailed?<><p role="alert" className={styles.error}>{error}</p><div className={styles.actions}><button type="button" className={styles.primary} disabled={busy} onClick={()=>void restoreSession()}>Retry session</button><button type="button" className={styles.secondary} disabled={busy} onClick={()=>void signOut()}>Forget saved sign-in</button></div></>:<form onSubmit={connect}><div className={styles.fields}><label className={styles.field+" "+styles.full}><span>Email</span><input type="email" autoComplete="username" disabled={busy} required value={email} onChange={e=>setEmail(e.target.value)}/></label><label className={styles.field+" "+styles.full}><span>Password</span><input type="password" autoComplete="current-password" disabled={busy} required value={password} onChange={e=>setPassword(e.target.value)}/></label></div>{rememberAvailable&&<label className={styles.checkLabel} style={{marginTop:12}}><input type="checkbox" checked={remember} disabled={busy} onChange={e=>setRemember(e.target.checked)}/> Keep me signed in on this device</label>}{error&&<p role="alert" className={styles.error}>{error}</p>}<div className={styles.save}><button type="submit" disabled={busy} className={styles.primary}><LockKeyhole size={16}/>{opening?"Loading workspace…":busy?"Signing in…":"Sign in"}</button></div></form>}
        <div className={styles.muted} style={{display:"flex",alignItems:"center",gap:8,marginTop:18}}><Database size={15}/> {rememberAvailable&&remember?"Sign in stays on this device":"Session stays in this tab"} · Staging data</div>
        <p className={styles.muted}><a href="/workspace" style={{color:"var(--accent)"}}>Return to sample workspace</a> · <a href="/?public=1" style={{color:"var(--accent)"}}>Public UID lookup</a></p>
      </div>
    </section>
  </main>;
}
