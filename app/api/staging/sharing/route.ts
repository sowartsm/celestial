import { NextRequest } from "next/server";
import { accessIdentity,accessReply,accessError } from "@/lib/workspace/friendAuth";
import { validFriendId } from "@/lib/workspace/friendAccess";
export const dynamic="force-dynamic";
export async function GET(request:NextRequest){
  try{
    const auth=await accessIdentity(request);
    if(auth.response)return auth.response;
    const {data,error}=await auth.server!.rpc("celestial_sharing_list",{p_admin_id:auth.userId});
    return error?accessError(error.code):accessReply({friends:data??[]});
  }catch{return accessReply({error:"Unable to load friend access."},503);}
}
export async function POST(request:NextRequest){
  try{
    const auth=await accessIdentity(request);
    if(auth.response)return auth.response;
    const server=auth.server!,adminId=auth.userId!;
    let a;try{a=await request.json()}catch{return accessReply({error:"Invalid request."},400);}
    if(!a||typeof a!=="object"||Array.isArray(a))return accessReply({error:"Invalid request."},400);
    if(a.type==="enroll"||a.type==="revoke"){
      if(a.type==="enroll"&&(typeof a.email!=="string"||a.email.length>254||!a.email.trim().includes("@")))return accessReply({error:"Enter a valid email."},400);
      if(a.type==="revoke"&&!validFriendId(a.friendId))return accessReply({error:"Invalid friend."},400);
      const {error}=await server.rpc("celestial_friend_member",{p_admin_id:adminId,p_operation:a.type,p_email:a.type==="enroll"?a.email.trim():null,p_friend_id:a.type==="revoke"?a.friendId:null});
      if(error)return accessError(error.code);
    }else return accessReply({error:"Invalid action."},400);
    return accessReply({ok:true});
  }catch{return accessReply({error:"Unable to change friend access."},503);}
}
