// Isolated development model. No Supabase or production credentials are used here.
export const relationships = ["Traveler", "Friend", "Co-op friend", "Old friend"] as const;
export type Relationship = typeof relationships[number];
export type EditablePlayer = {
  name: string; nickname: string; relationship: Relationship;
  origin: string; tags: string; note: string; friendNote: string; privateNote: string;
};
export type Player = EditablePlayer & {
  uid: string; firstEncounter: string; encounters: string[]; starred: boolean;
};
export type Change = { uid: string; name: string; timestamp: string; message: string };
export type WorkspaceState = { players: Player[]; history: Change[] };
export type Action =
  | { type: "add"; uid: string; name: string; relationship: Relationship; timestamp: string }
  | { type: "edit"; uid: string; patch: Partial<EditablePlayer>; timestamp: string }
  | { type: "star"; uid: string; timestamp: string }
  | { type: "encounter"; uid: string; timestamp: string; manual?: boolean };
export function blankPlayer(): EditablePlayer {
  return { name: "", nickname: "", relationship: "Traveler", origin: "", tags: "", note: "", friendNote: "", privateNote: "" };
}
const sample = [
  ["880123456", "Aster", "Ast", "Friend", "Co-op", "2023-11-24T19:20:00+05:30", "2026-12-23T20:12:00+05:30", true, "Usually plays in the evening."],
  ["852406118", "Selene", "Luna", "Co-op friend", "Domains", "2024-02-11T18:23:00+05:30", "2026-12-21T18:40:00+05:30", false, "Met while farming artifacts."],
  ["1804123872", "Nyx", "", "Traveler", "Random co-op", "2025-07-18T13:11:00+05:30", "2026-12-18T22:09:00+05:30", false, ""],
  ["861903241", "Lumi", "Lumie", "Friend", "Discord", "2024-04-06T17:09:00+05:30", "2026-12-14T17:31:00+05:30", true, "Often helps with bosses."],
  ["891525708", "Vesper", "", "Old friend", "In-game", "2023-12-25T20:10:00+05:30", "2026-12-11T20:15:00+05:30", false, ""],
  ["807241639", "Mira", "Mirai", "Co-op friend", "Domains", "2025-01-13T19:30:00+05:30", "2026-12-05T19:18:00+05:30", false, ""],
  ["872900451", "Noelle", "", "Traveler", "In-game", "2026-02-14T16:13:00+05:30", "2026-12-01T16:41:00+05:30", false, ""],
  ["816055902", "Iris", "Ri", "Friend", "Co-op", "2024-09-09T20:35:00+05:30", "2026-11-29T18:22:00+05:30", true, ""],
] as const;
export function initialWorkspace(): WorkspaceState {
  return {
    players: sample.map(([uid,name,nickname,relationship,origin,firstEncounter,last,starred,note]) =>
      ({ ...blankPlayer(), uid,name,nickname,relationship,origin,firstEncounter, encounters:[last,firstEncounter],starred,note })),
    history: [{ uid:"880123456",name:"Aster",timestamp:"2026-12-23T20:12:00+05:30",message:"Encounter recorded" }],
  };
}
const fieldLabels: Record<keyof EditablePlayer, string> = {
  name:"Name",nickname:"Nickname",relationship:"Relationship",origin:"Origin",tags:"Tags",note:"Public note",friendNote:"Friends note",privateNote:"Private note"
};
export function reducer(state: WorkspaceState, action: Action): WorkspaceState {
  if (action.type === "add") {
    if (state.players.some(p => p.uid === action.uid) || !/^\d+$/.test(action.uid) || !action.name.trim()) return state;
    const player: Player = { ...blankPlayer(), uid:action.uid,name:action.name.trim(),relationship:action.relationship,
      firstEncounter:action.timestamp,encounters:[action.timestamp],starred:false };
    return { players:[player,...state.players], history:[{uid:player.uid,name:player.name,timestamp:action.timestamp,message:"Player added"},...state.history] };
  }
  const old = state.players.find(p => p.uid === action.uid);
  if (!old) return state;
  let player = old;
  let messages: string[] = [];
  if (action.type === "star") {
    player = {...old, starred:!old.starred};
    messages = [player.starred ? "Player starred" : "Player unstarred"];
  } else if (action.type === "encounter") {
    const encounters=[action.timestamp,...old.encounters].sort((a,b)=>Date.parse(b)-Date.parse(a));
    player = {...old, encounters, firstEncounter:encounters[encounters.length-1]};
    messages = ["Encounter recorded"];
  } else if (action.type === "edit") {
    const patch = {...action.patch};
    if (patch.name !== undefined && !patch.name.trim()) return state;
    const changed = (Object.keys(patch) as (keyof EditablePlayer)[]).filter(k => patch[k] !== undefined && patch[k] !== old[k]);
    if (!changed.length) return state;
    player = {...old,...patch};
    messages = changed.map(k => fieldLabels[k] + " updated: " + (old[k] || "—") + " → " + (player[k] || "—"));
  }
  const changes = messages.map(message => ({uid:old.uid,name:player.name,timestamp:action.timestamp,message}));
  return {players:state.players.map(p=>p.uid===old.uid?player:p), history:[...changes,...state.history]};
}
export function formatDate(s:string) {
  if (!s || !Number.isFinite(Date.parse(s))) return "Unknown";
  return new Intl.DateTimeFormat("en-GB",{ day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Kolkata"}).format(new Date(s));
}
export function formatTime(s:string) {
  if (!s || !Number.isFinite(Date.parse(s))) return "Unknown";
  return new Intl.DateTimeFormat("en-GB",{ hour:"2-digit",minute:"2-digit",timeZone:"Asia/Kolkata"}).format(new Date(s));
}
export function anniversary(s:string) {
  if (!s || !Number.isFinite(Date.parse(s))) return "Unknown";
  return new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"long",timeZone:"Asia/Kolkata"}).format(new Date(s));
}
