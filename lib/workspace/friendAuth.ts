import { authFailureStatus } from "@/lib/workspace/authStatus";
import { NextRequest,NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
export function accessReply(body:object,status=200){return NextResponse.json(body,{status,headers:{"Cache-Control":"no-store, private"}});}
export async function accessIdentity(request:NextRequest){
  const url=process.env.NEXT_PUBLIC_CELESTIAL_STAGING_URL;
  const key=process.env.NEXT_PUBLIC_CELESTIAL_STAGING_PUBLISHABLE_KEY;
  const secret=process.env.CELESTIAL_STAGING_SECRET_KEY;
  if(!url||!key||!secret)return {response:accessReply({error:"Staging configuration is incomplete."},503)};
  const token=request.headers.get("authorization")?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if(!token)return {response:accessReply({error:"Sign in required."},401)};
  const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
  const {data,error}=await createClient(url,key,options).auth.getUser(token);
  if(error||!data.user){const status=error?authFailureStatus(error):401;return {response:accessReply({error:status===401?"Invalid or expired session.":"Authentication temporarily unavailable."},status)};}
  return {server:createClient(url,secret,options),userId:data.user.id};
}
export function accessError(code?:string){return code==="42501"?accessReply({error:"Admin membership required."},403):code==="PGRST202"?accessReply({error:"Run staging migration 009_friend_access.sql first."},503):code==="P0002"?accessReply({error:"Account or player not found. Create a staging Auth account first."},404):accessReply({error:"Unable to update access. Refresh and try again."},503);}
