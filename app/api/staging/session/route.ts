import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, private" } });
}

// Only the explicitly named staging project can be reached here.
// Legacy API environment variables are deliberately not used.
export async function GET(request: NextRequest) {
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
    const { data: identity, error: authError } = await authClient.auth.getUser(match[1]);
    if (authError || !identity.user) return reply({ error: "Invalid or expired session." }, 401);

    // Never trust an email, role, or user ID supplied by the browser.
    // The privileged client is constructed only in this server route.
    const server = createClient(url, secret, options);
    const { data: membership, error: roleError } = await server
      .from("workspace_members").select("role").eq("user_id", identity.user.id).maybeSingle();
    if (roleError) return reply({ error: "Unable to check workspace membership." }, 503);
    if (membership?.role !== "admin") return reply({ error: "Admin membership required." }, 403);

    const [players, encounters, history] = await Promise.all([
      server.from("nemesam").select("id", { count: "exact", head: true }).is("deleted_at", null),
      server.from("encounters").select("id", { count: "exact", head: true }),
      server.from("player_history").select("id", { count: "exact", head: true }),
    ]);
    if (players.error || encounters.error || history.error) return reply({ error: "Unable to read staging tables." }, 503);
    return reply({ role: "admin", players: players.count ?? 0, encounters: encounters.count ?? 0, history: history.count ?? 0 });
  } catch {
    return reply({ error: "Staging connection failed. Check the local environment configuration." }, 503);
  }
}
