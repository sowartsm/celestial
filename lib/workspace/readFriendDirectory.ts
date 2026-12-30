import type {SupabaseClient} from "@supabase/supabase-js";
import {accessReply,accessError} from "./friendAuth";
import {friendEntry,type FriendEntry} from "./friendAccess";

// Caller must supply a verified user identity; the RPC checks current friend membership on every page.
export async function readFriendDirectory(server:SupabaseClient,userId:string){
    const players:FriendEntry[]=[];
    for(let offset=0;;offset+=500){
      const {data,error}=await server.rpc("celestial_friend_directory",{p_user_id:userId,p_offset:offset});
      if(error)return accessError(error.code);
      if(data?.allowed!==true)return accessReply({error:"Friend membership required."},403);
      if(!Array.isArray(data.players)||data.players.length>500)return accessReply({error:"Invalid directory response."},503);
      players.push(...data.players.map(friendEntry));
      if(data.players.length<500)break;
    }
    return accessReply({role:"friend",players});
}
