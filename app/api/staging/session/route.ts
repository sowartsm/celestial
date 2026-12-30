import { authFailureStatus } from "@/lib/workspace/authStatus";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { ServerTimings } from "@/lib/workspace/serverTimings";

export const dynamic = "force-dynamic";

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, private" } });
}

// Only the explicitly named staging project can be reached here.
// Legacy API environment variables are deliberately not used.
export async function GET(request: NextRequest) {
  const timing=new ServerTimings();
  return timing.finish(await handleGet(request,timing));
}
async function handleGet(request:NextRequest,timing:ServerTimings){
  const url = process.env.NEXT_PUBLIC_CELESTIAL_STAGING_URL;
  const publishable = process.env.NEXT_PUBLIC_CELESTIAL_STAGING_PUBLISHABLE_KEY;
  const secret = process.env.CELESTIAL_STAGING_SECRET_KEY;
  if (!url || !publishable || !secret) return reply({ error: "Staging configuration is incomplete." }, 503);

  const authHeader = request.headers.get("authorization");
  const match = authHeader?.match(/^Bearer ([^\s]+)$/i);
  if (!match) return reply({ error: "Sign in required." }, 401);
  try {
    const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
    const authClient = createClient(url, publishable, options);
    const { data: identity, error: authError } = await timing.measure("auth",()=>authClient.auth.getUser(match[1]));
    if (authError || !identity.user) {const status=authError?authFailureStatus(authError):401;return reply({error:status===401?"Invalid or expired session.":"Authentication temporarily unavailable."},status);}

    // Never trust an email, role, or user ID supplied by the browser.
    // The privileged client is constructed only in this server route.
    const server = createClient(url, secret, options);
    const userId=identity.user.id;
    const {data,error}=await timing.measure("admin_stats",()=>server.rpc("celestial_admin_stats",{p_user_id:userId}));
    if(error?.code==="PGRST202")return reply({error:"Run staging migration 005_fast_reads.sql first."},503);
    if(error||!data||typeof data!=="object")return reply({error:"Unable to verify staging access."},503);
    if(data.allowed===false)return reply({error:"Admin membership required."},403);
    if(data.allowed!==true)return reply({error:"Invalid staging access response."},503);
    timing.record("db_membership",data.membership_ms);
    timing.record("db_stats",data.stats_ms);
    return reply({role:"admin",players:data.players,encounters:data.encounters,history:data.history});
  } catch {
    return reply({ error: "Staging connection failed. Check the local environment configuration." }, 503);
  }
}
