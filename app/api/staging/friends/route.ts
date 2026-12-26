import { NextRequest } from "next/server";
import { accessIdentity,accessReply,accessError } from "@/lib/workspace/friendAuth";
import { friendEntry,friendProfile,numericUid,type FriendEntry } from "@/lib/workspace/friendAccess";
export const dynamic="force-dynamic";
export async function GET(request:NextRequest){
  try{
    const auth=await accessIdentity(request);
    if(auth.response)return auth.response;
    const server=auth.server!,userId=auth.userId!;
    const params=request.nextUrl.searchParams;
    const search=params.get("search");
    if(search!==null){
      const query=search.trim();
      if(!query||query.length>300||params.getAll("search").length!==1||Array.from(params.keys()).some(k=>k!=="search"))return accessReply({error:"Enter a note search of 1–300 characters."},400);
      const uids:string[]=[];
      for(let offset=0;;offset+=500){
        const {data,error}=await server.rpc("celestial_search_friend_notes",{p_user_id:userId,p_query:query,p_offset:offset});
        if(error?.code==="PGRST202")return accessReply({error:"Run staging migration 014_friend_note_search.sql first."},503);
        if(error)return accessError(error.code);
        if(data?.allowed!==true)return accessReply({error:"Friend membership required."},403);
        if(!Array.isArray(data.uids)||data.uids.length>500||data.uids.some((v:unknown)=>!numericUid(v)))return accessReply({error:"Invalid note search response."},503);
        uids.push(...data.uids);
        if(data.uids.length<500)break;
      }
      return accessReply({uids});
    }
    const uid=params.get("player");
    if(uid!==null){
      if(!numericUid(uid))return accessReply({error:"Invalid UID."},400);
      const {data,error}=await server.rpc("celestial_friend_profile",{p_user_id:userId,p_uid:uid});
      if(error)return accessError(error.code);
      if(data?.allowed!==true)return accessReply({error:"Friend membership required."},403);
      if(!data.player)return accessReply({error:"Player not found."},404);
      return accessReply({player:friendProfile(data.player)});
    }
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
  }catch{return accessReply({error:"Unable to load players."},503);}
}
