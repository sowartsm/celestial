import { removePlayer, type Category, type Change, type Player, type WorkspaceState } from "./model";

// Save confirmations and on-demand reads merge into the lightweight directory.
export type WorkspaceDelta =
  | { kind:"player"; player:Player; history:Change[] }
  | { kind:"deleted"; uid:string }
  | { kind:"star"; uid:string; starred:boolean }
  | { kind:"category"; id:string; category:Category|null }
  | { kind:"activity"; history:Change[] }
  | {kind:"batch";players:Player[];category?:Category;invalidateHistory:boolean};

function mergeHistory(existing:Change[],incoming:Change[],uid:string):Change[]{
  // Both lists are already sorted newest first. Replace only this player's
  // history, preserving unrelated records and duplicate same-time encounters.
  const retained=existing.filter(h=>h.uid!==uid);
  const merged:Change[]=[];
  let i=0,j=0;
  while(i<retained.length&&j<incoming.length){
    if(Date.parse(incoming[j].timestamp)>=Date.parse(retained[i].timestamp))merged.push(incoming[j++]);
    else merged.push(retained[i++]);
  }
  return merged.concat(retained.slice(i),incoming.slice(j));
}

export function mergeWorkspaceDelta(state:WorkspaceState,delta:WorkspaceDelta):WorkspaceState {
  if(!delta||typeof delta!=="object")throw new Error("Invalid save confirmation.");
  switch(delta.kind){
    case "deleted":{
      if(typeof delta.uid!=="string"||!/^\d{1,32}$/.test(delta.uid))throw new Error("Invalid deletion confirmation.");
      return removePlayer(state,delta.uid);
    }
    case "player":{
      const player=delta.player;
      if(!player||typeof player.uid!=="string"||!Array.isArray(player.encounters)||!Array.isArray(delta.history)||delta.history.some(h=>!h||h.uid!==player.uid))
        throw new Error("Invalid player save confirmation.");
      const exists=state.players.some(p=>p.uid===player.uid);
      return {...state,players:exists?state.players.map(p=>p.uid===player.uid?player:p):[player,...state.players],
        history:mergeHistory(state.history,delta.history,player.uid)};
    }
    case "batch":{
      if(!Array.isArray(delta.players)||delta.players.some(p=>!p||typeof p.uid!=="string"||p.detailsLoaded!==false))throw new Error("Invalid batch response.");
      const updates=new Map(delta.players.map(p=>[p.uid,p]));
      const players=state.players.map(p=>{
        const next=updates.get(p.uid);
        if(!next)return p;
        updates.delete(p.uid);
        return delta.invalidateHistory?next:{...p,starred:next.starred,archivedAt:next.archivedAt};
      });
      const category=delta.category;
      return {...state,players:[...players,...updates.values()],categories:category?state.categories.map(c=>c.id===category.id?category:c):state.categories,activityLoaded:delta.invalidateHistory?false:state.activityLoaded};
    }
    case "activity":{
      if(!Array.isArray(delta.history))throw new Error("Invalid activity response.");
      return {...state,history:delta.history,activityLoaded:true};
    }
    case "star":{
      if(typeof delta.uid!=="string"||typeof delta.starred!=="boolean")throw new Error("Invalid star confirmation.");
      return {...state,players:state.players.map(p=>p.uid===delta.uid&&p.starred!==delta.starred?{...p,starred:delta.starred}:p)};
    }
    case "category":{
      if(typeof delta.id!=="string"||(delta.category!==null&&(!delta.category||delta.category.id!==delta.id||!Array.isArray(delta.category.uids))))
        throw new Error("Invalid category confirmation.");
      const category=delta.category;
      if(!category)return {...state,categories:state.categories.filter(c=>c.id!==delta.id)};
      return {...state,categories:state.categories.some(c=>c.id===delta.id)?state.categories.map(c=>c.id===delta.id?category:c):[...state.categories,category]};
    }
    default:throw new Error("Unrecognized save confirmation. Refresh the workspace.");
  }
}
