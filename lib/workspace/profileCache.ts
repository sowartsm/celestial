import type {WorkspaceState} from "./model";

// Only cache bodies in memory; never persist notes, encounters or history to disk.
// Keep current/prefetched profiles and a small number of already opened profiles.
// The lightweight directory and its searchable/sortable fields are not evicted.
export function compactProfiles(state:WorkspaceState,keep:ReadonlySet<string>,limit:number,releaseActivity:boolean):WorkspaceState{
  const retained=new Set(keep);
  for(const player of state.players){
    if(player.detailsLoaded===true&&retained.size<limit)retained.add(player.uid);
  }
  const dropped=new Set<string>();
  const players=state.players.map(player=>{
    if(player.detailsLoaded!==true||retained.has(player.uid))return player;
    dropped.add(player.uid);
    return {...player,detailsLoaded:false,note:"",friendNote:"",privateNote:"",dob:"",
      lastEncounter:player.lastEncounter??player.encounters[0]??"",
      encounterCount:player.encounterCount??player.encounters.length,
      encounters:[],encounterRecords:undefined};
  });
  // If full activity is loaded it is complete; do not silently remove entries.
  // When releasing activity, keep histories for the still-hydrated profiles.
  const unloadActivity=releaseActivity&&state.activityLoaded===true;
  const trimHistory=releaseActivity&&state.history.some(h=>!retained.has(h.uid));
  if(!dropped.size&&!unloadActivity&&!trimHistory)return state;
  const history=releaseActivity?state.history.filter(h=>retained.has(h.uid)):
    state.activityLoaded===true?state.history:state.history.filter(h=>!dropped.has(h.uid));
  return {...state,players,history,activityLoaded:unloadActivity?false:state.activityLoaded};
}
