"use client";
import { useRef, useState, type FormEvent } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { CheckCircle2, Database, LockKeyhole, LogOut, Sparkles } from "lucide-react";
import Workspace from "./Workspace";
import type { Action, WorkspaceState } from "@/lib/workspace/model";
import type { WorkspaceDelta } from "@/lib/workspace/delta";
import styles from "./workspace.module.css";
import { useWorkspaceTheme } from "./useWorkspaceTheme";

type Connection = { role: "admin"; players: number; encounters: number; history: number };
const url = process.env.NEXT_PUBLIC_CELESTIAL_STAGING_URL;
const key = process.env.NEXT_PUBLIC_CELESTIAL_STAGING_PUBLISHABLE_KEY;

export default function StagingConnect() {
  const client = useRef<SupabaseClient | null>(null);
  const [workspace,setWorkspace]=useState<WorkspaceState|null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [result, setResult] = useState<Connection | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [theme,toggleTheme] = useWorkspaceTheme();

  async function connect(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!url || !key) { setError("Add the staging URL and publishable key to .env.local, then restart Next.js."); return; }
    setBusy(true); setError(""); setResult(null);
    try {
      client.current ??= createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false }
      });
      const auth = await client.current.auth.signInWithPassword({ email: email.trim(), password });
      setPassword("");
      if (auth.error || !auth.data.session) { setError("Sign-in failed. Check your staging account credentials."); return; }
      const response = await fetch("/api/staging/session", {
        headers: { Authorization: "Bearer " + auth.data.session.access_token },
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok || data.role !== "admin") {
        await client.current.auth.signOut({ scope: "local" });
        setError(data.error || "Admin access was not granted.");
        return;
      }
      setResult(data as Connection);
    } catch {
      setPassword("");
      setError("Unable to connect to the staging project. Check your URL and keys.");
      await client.current?.auth.signOut({ scope: "local" }).catch(() => {});
    } finally { setBusy(false); }
  }
  async function signOut() {
    await client.current?.auth.signOut({ scope: "local" }).catch(() => {});
    setWorkspace(null); setResult(null); setError(""); setPassword("");
  }

  async function requestData(path="",action?:Action):Promise<unknown> {
    const session = (await client.current?.auth.getSession())?.data.session;
    if (!session) throw new Error("Session expired. Sign out and sign in again.");
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),25000);
    try {
      const response=await fetch("/api/staging/workspace"+path,{
        method:action?"POST":"GET",
        headers:{Authorization:"Bearer "+session.access_token, ...(action?{"Content-Type":"application/json"}:{})},
        body:action?JSON.stringify(action):undefined,cache:"no-store",signal:controller.signal
      });
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||"Staging request failed.");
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
  async function openWorkspace(){
    setBusy(true);setError("");
    try{setWorkspace(await requestWorkspace());}
    catch(e){setError(e instanceof Error?e.message:"Cannot open staging workspace.");}
    finally{setBusy(false);}
  }
  if(workspace)return <Workspace live={{initial:workspace,mutate:mutateWorkspace,reload:requestWorkspace,loadPlayer,loadActivity,searchNotes,signOut}}/>;
  return <main className={styles.root} data-theme={theme}>
    <header className={styles.top}><div className={styles.brand}><Sparkles size={20}/><b>Celestial</b><span>Staging connection</span></div><button type="button" className={styles.secondary} onClick={toggleTheme}>Switch theme</button></header>
    <section className={styles.single}>
      <div className={styles.connectCard}>
        <div className={styles.heading}><h1>Staging access</h1><p>Verify authentication and database connectivity.</p></div>
        {result?<><div className={styles.actions} style={{color:"var(--green)",marginBottom:16}}><CheckCircle2 size={22}/> Authenticated as admin</div><div className={styles.stats}><div><small>Players</small><b>{result.players}</b></div><div><small>Encounters</small><b>{result.encounters}</b></div><div><small>History entries</small><b>{result.history}</b></div><div><small>Database</small><b>Connected</b></div></div>{error&&<p role="alert" className={styles.error}>{error}</p>}<div className={styles.actions}><button type="button" disabled={busy} onClick={openWorkspace} className={styles.primary}>{busy?"Opening…":"Open staging workspace"}</button><button type="button" disabled={busy} onClick={signOut} className={styles.secondary}><LogOut size={16}/> Sign out</button></div></>:<form onSubmit={connect}><div className={styles.fields}><label className={styles.field+" "+styles.full}><span>Email</span><input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label className={styles.field+" "+styles.full}><span>Password</span><input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label></div>{error&&<p role="alert" className={styles.error}>{error}</p>}<div className={styles.save}><button type="submit" disabled={busy} className={styles.primary}><LockKeyhole size={16}/>{busy?"Connecting…":"Connect as admin"}</button></div></form>}
        <div className={styles.muted} style={{display:"flex",alignItems:"center",gap:8,marginTop:18}}><Database size={15}/> Session stays in this tab · Staging data</div>
        <p className={styles.muted}><a href="/workspace" style={{color:"var(--accent)"}}>Return to sample workspace</a></p>
      </div>
    </section>
  </main>;
}
