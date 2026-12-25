import {NextRequest} from "next/server";
import {createClient} from "@supabase/supabase-js";
import {accessReply} from "@/lib/workspace/friendAuth";
import {numericUid,publicProfile} from "@/lib/workspace/friendAccess";
export const dynamic="force-dynamic";
export async function GET(request:NextRequest){
  // No list, partial match, name search or wildcard query.
  const params=request.nextUrl.searchParams;
  const uid=params.get("uid");
  if(!numericUid(uid)||params.getAll("uid").length!==1||Array.from(params.keys()).some(key=>key!=="uid"))return accessReply({error:"Enter an exact numeric UID."},400);
  const url=process.env.NEXT_PUBLIC_CELESTIAL_STAGING_URL,secret=process.env.CELESTIAL_STAGING_SECRET_KEY;
  if(!url||!secret)return accessReply({error:"Lookup unavailable."},503);
  try{
    const server=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    const {data,error}=await server.rpc("celestial_public_lookup",{p_uid:uid});
    if(error)return accessReply({error:"Lookup unavailable."},503);
    return accessReply({player:data?publicProfile(data):null});
  }catch{return accessReply({error:"Lookup unavailable."},503);}
}
