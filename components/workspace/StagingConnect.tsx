"use client";
import { useRef, useState, type FormEvent } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { CheckCircle2, Database, LockKeyhole, LogOut, Sparkles } from "lucide-react";
import styles from "./workspace.module.css";

type Connection = { role: "admin"; players: number; encounters: number; history: number };
const url = process.env.NEXT_PUBLIC_CELESTIAL_STAGING_URL;
const key = process.env.NEXT_PUBLIC_CELESTIAL_STAGING_PUBLISHABLE_KEY;

export default function StagingConnect() {
  const client = useRef<SupabaseClient | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [result, setResult] = useState<Connection | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [theme, setTheme] = useState<"dark"|"light">("dark");

  async function connect(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!url || !key) { setError("Add the staging URL and publishable key to .env.local, then restart Next.js."); return; }
    setBusy(true); setError(""); setResult(null);
    try {
      client.current ??= createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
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
    setResult(null); setError(""); setPassword("");
  }

  return <main className={styles.root} data-theme={theme}>
    <header className={styles.top}><div className={styles.brand}><Sparkles size={20}/><b>Celestial</b><span>Staging connection</span></div><button type="button" className={styles.secondary} onClick={()=>setTheme(t=>t==="dark"?"light":"dark")}>Switch theme</button></header>
    <section className={styles.single}>
      <div style={{maxWidth:440,margin:"42px auto",background:"var(--panel)",border:"1px solid var(--edge)",borderRadius:14,padding:24}}>
        <div className={styles.heading}><h1>Staging access</h1><p>Verify authentication and database connectivity.</p></div>
        {result?<><div className={styles.actions} style={{color:"var(--green)",marginBottom:16}}><CheckCircle2 size={22}/> Authenticated as admin</div><div className={styles.stats}><div><small>Players</small><b>{result.players}</b></div><div><small>Encounters</small><b>{result.encounters}</b></div><div><small>History entries</small><b>{result.history}</b></div><div><small>Database</small><b>Connected</b></div></div><button type="button" onClick={signOut} className={styles.secondary}><LogOut size={16}/> Sign out</button></>:<form onSubmit={connect}><div className={styles.fields}><label className={styles.field+" "+styles.full}><span>Email</span><input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label className={styles.field+" "+styles.full}><span>Password</span><input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label></div>{error&&<p role="alert" className={styles.error}>{error}</p>}<div className={styles.save}><button type="submit" disabled={busy} className={styles.primary}><LockKeyhole size={16}/>{busy?"Connecting…":"Connect as admin"}</button></div></form>}
        <div className={styles.muted} style={{display:"flex",alignItems:"center",gap:8,marginTop:18}}><Database size={15}/> Test session only · Staging data</div>
        <p className={styles.muted}><a href="/workspace" style={{color:"var(--accent)"}}>Return to sample workspace</a></p>
      </div>
    </section>
  </main>;
}
