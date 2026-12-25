// Explicit permitted fields. Do not use the admin Player model in friend requests.
export type FriendEntry={uid:string;name:string;nickname:string};
export type PublicProfile={uid:string;name:string;note:string};
export type FriendProfile=FriendEntry&{note:string;friendNote:string};
export type FriendDirectory={role:"friend";players:FriendEntry[]};
export type FriendAccount={id:string;email:string};
export type SharingAction={type:"enroll";email:string}|{type:"revoke";friendId:string};
const string=(v:unknown)=>typeof v==="string"?v:"";
export function friendEntry(row:Record<string,unknown>):FriendEntry{return {uid:string(row.uid),name:string(row.name),nickname:string(row.nickname)};}
export function publicProfile(row:Record<string,unknown>):PublicProfile{return {uid:string(row.uid),name:string(row.name),note:string(row.note)};}
export function friendProfile(row:Record<string,unknown>):FriendProfile{return {...friendEntry(row),note:string(row.note),friendNote:string(row.friendNote)};}
export const numericUid=(v:unknown):v is string=>typeof v==="string"&&/^\d{1,32}$/.test(v);
export const validFriendId=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function filterFriendEntries<T extends FriendEntry>(players:T[],query:string){const q=query.trim().toLowerCase();return players.filter(p=>[p.uid,p.name,p.nickname].some(v=>v.toLowerCase().includes(q)));}
