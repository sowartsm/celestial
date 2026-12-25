"use client";
import { useRef, useState, type FormEvent } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Database, LockKeyhole, Sparkles } from "lucide-react";
import Workspace from "./Workspace";
import FriendWorkspace from "./FriendWorkspace";
import type {FriendDirectory,FriendProfile,FriendAccount,SharingAction} from "@/lib/workspace/friendAccess";
class RequestError extends Error{constructor(message:string,readonly status:number){super(message)}}
import type { Action, WorkspaceState } from "@/lib/workspace/model";
import type { WorkspaceDelta } from "@/lib/workspace/delta";
import styles from "./workspace.module.css";
import { useWorkspaceTheme } from "./useWorkspaceTheme";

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

  async function connect(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!url || !key) { setError("Add the staging URL and publishable key to .env.local, then restart Next.js."); return; }
    setBusy(true); setError("");
    try {
      client.current ??= createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false }
      });
      const auth = await client.current.auth.signInWithPassword({ email: email.trim(), password });
      setPassword("");
      if (auth.error || !auth.data.session) { setError("Sign-in failed. Check your staging account credentials."); return; }
      // The directory endpoint already checks both the token and admin role.
      // Avoid an extra authenticated stats request before opening the registry.
      setOpening(true);
      try{
        const initial=await requestData("",undefined,auth.data.session.access_token) as WorkspaceState;
        if(!Array.isArray(initial.players)||!Array.isArray(initial.categories)||!Array.isArray(initial.history))throw new Error("Invalid workspace response.");
        setWorkspace(initial);setFriend(null);
      }catch(error){
        if(!(error instanceof RequestError)||error.status!==403)throw error;
        const initial=await requestData("",undefined,auth.data.session.access_token,"friends") as FriendDirectory;
        if(initial.role!=="friend"||!Array.isArray(initial.players))throw new Error("Invalid friend directory.");
        setFriend(initial);setWorkspace(null);
      }
    } catch(e) {
      setPassword("");
      setError(e instanceof Error?e.message:"Unable to open the staging workspace.");
      await client.current?.auth.signOut({ scope: "local" }).catch(() => {});
    } finally { setBusy(false);setOpening(false); }
  }
  async function signOut() {
    await client.current?.auth.signOut({ scope: "local" }).catch(() => {});
    setWorkspace(null); setFriend(null); setError(""); setPassword("");
  }

  async function requestData(path="",action?:Action|SharingAction,initialToken?:string,endpoint:"workspace"|"friends"|"sharing"="workspace"):Promise<unknown> {
    const accessToken=initialToken??(await client.current?.auth.getSession())?.data.session?.access_token;
    if (!accessToken) throw new Error("Session expired. Sign out and sign in again.");
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),25000);
    try {
      const response=await fetch("/api/staging/"+endpoint+path,{
        method:action?"POST":"GET",
        headers:{Authorization:"Bearer "+accessToken, ...(action?{"Content-Type":"application/json"}:{})},
        body:action?JSON.stringify(action):undefined,cache:"no-store",signal:controller.signal
      });
      const data=await response.json();
      if(!response.ok)throw new RequestError(data.error||"Staging request failed.",response.status);
      return data;
    }catch(error){
      if(controller.signal.aborted)throw new Error(action?"Request timed out. Its final database result is not confirmed.":"Loading timed out. Please retry.");
      throw error;
    }finally{clearTimeout(timer);}
  }
  async function requestWorkspace(){return await requestData() as WorkspaceState;}
  async function mutateWorkspace(action:Action){return await requestData("",action) as WorkspaceDelta;}
  async function loadPlayer(uid:string){return await requestData("?player="+encodeURIComponent(uid)) as WorkspaceDelta;}
  async function loadActivity(){return await requestData("?activity=1") as WorkspaceDelta;}
  async function searchNotes(query:string){return (await requestData("?search="+encodeURIComponent(query)) as {uids:string[]}).uids;}
  async function loadFriendDirectory(){return await requestData("",undefined,undefined,"friends") as FriendDirectory;}
  async function loadFriendProfile(uid:string){return (await requestData("?player="+encodeURIComponent(uid),undefined,undefined,"friends") as {player:FriendProfile}).player;}
  async function loadSharing(){return (await requestData("",undefined,undefined,"sharing") as {friends:FriendAccount[]}).friends;}
  async function changeSharing(action:SharingAction){await requestData("",action,undefined,"sharing");}
  if(friend)return <FriendWorkspace initial={friend} loadDirectory={loadFriendDirectory} loadProfile={loadFriendProfile} signOut={signOut}/>;
  if(workspace)return <Workspace live={{initial:workspace,mutate:mutateWorkspace,reload:requestWorkspace,loadPlayer,loadActivity,searchNotes,signOut,loadSharing,changeSharing}}/>;
  return <main className={styles.root} data-theme={theme}>
    <header className={styles.top}><div className={styles.brand}><Sparkles size={20}/><b>Celestial</b><span>Staging connection</span></div><button type="button" className={styles.secondary} onClick={toggleTheme}>Switch theme</button></header>
    <section className={styles.single}>
      <div className={styles.connectCard}>
        <div className={styles.heading}><h1>Staging access</h1><p>Sign in to your staging workspace.</p></div>
        <form onSubmit={connect}><div className={styles.fields}><label className={styles.field+" "+styles.full}><span>Email</span><input type="email" autoComplete="username" disabled={busy} required value={email} onChange={e=>setEmail(e.target.value)}/></label><label className={styles.field+" "+styles.full}><span>Password</span><input type="password" autoComplete="current-password" disabled={busy} required value={password} onChange={e=>setPassword(e.target.value)}/></label></div>{error&&<p role="alert" className={styles.error}>{error}</p>}<div className={styles.save}><button type="submit" disabled={busy} className={styles.primary}><LockKeyhole size={16}/>{opening?"Loading workspace…":busy?"Signing in…":"Sign in"}</button></div></form>
        <div className={styles.muted} style={{display:"flex",alignItems:"center",gap:8,marginTop:18}}><Database size={15}/> Session stays in this tab · Staging data</div>
        <p className={styles.muted}><a href="/workspace" style={{color:"var(--accent)"}}>Return to sample workspace</a></p>
      </div>
    </section>
  </main>;
}
