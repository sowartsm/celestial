"use client";
import {useEffect,useState,type FormEvent} from "react";
import {UserPlus,UserMinus,RefreshCw,ShieldCheck} from "lucide-react";
import type {FriendAccount,SharingAction} from "@/lib/workspace/friendAccess";
import styles from "./workspace.module.css";
export default function FriendAccessManager({load,mutate}:{load:()=>Promise<FriendAccount[]>;mutate:(action:SharingAction)=>Promise<void>}){
  const [friends,setFriends]=useState<FriendAccount[]>([]);const [email,setEmail]=useState("");
  const [busy,setBusy]=useState(true);const [error,setError]=useState("");const [message,setMessage]=useState("");
  useEffect(()=>{let active=true;void load().then(rows=>{if(active)setFriends(rows)}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Unable to load friend access.")}).finally(()=>{if(active)setBusy(false)});return()=>{active=false}},[load]);
  async function refresh(){setFriends(await load());}
  async function perform(action:SharingAction,label:string){
    if(busy)return;setBusy(true);setError("");setMessage("");
    try{await mutate(action);await refresh();setMessage(label);if(action.type==="enroll")setEmail("");}
    catch(e){setError(e instanceof Error?e.message:"Unable to update access.");}
    finally{setBusy(false)}
  }
  function enroll(event:FormEvent){event.preventDefault();if(email.trim())void perform({type:"enroll",email:email.trim()},"Friend access granted.");}
  return <section className={styles.single}><div className={styles.sharingManager}>
    <div className={styles.sectionHead}><h2><ShieldCheck size={18}/> Friend access</h2><button className={styles.icon} type="button" disabled={busy} aria-label="Refresh friend accounts" onClick={async()=>{setBusy(true);setError("");try{await refresh()}catch(e){setError(e instanceof Error?e.message:"Refresh failed.")}finally{setBusy(false)}}}><RefreshCw size={15}/></button></div>
    <p className={styles.muted}>Friends can browse and search all active players. They can read public and friends notes, but cannot change anything or view private notes or history.</p>
    <form className={styles.categoryCreate} onSubmit={enroll}><label className={styles.field}><span>Existing staging Auth account</span><input type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="friend@example.com" disabled={busy}/></label><button className={styles.primary} disabled={busy||!email.trim()} type="submit"><UserPlus size={16}/> Add friend</button></form>
    <p className={styles.muted}>Create the account in Supabase Authentication first, then enter its email here.</p>
    {error&&<p className={styles.error} role="alert">{error}</p>}{message&&<p className={styles.muted} role="status">{message}</p>}
    <div className={styles.friendRows}>{friends.map(friend=><div key={friend.id} className={styles.sharingRow}><b>{friend.email||friend.id}</b><button className={styles.secondary} type="button" disabled={busy} onClick={()=>{if(window.confirm("Revoke all friend access for "+friend.email+"?"))void perform({type:"revoke",friendId:friend.id},"Friend access revoked.")}}><UserMinus size={15}/> Revoke</button></div>)}</div>
    {!friends.length&&<p className={styles.empty}>{busy?"Loading…":"No friend accounts yet."}</p>}
  </div></section>;
}
