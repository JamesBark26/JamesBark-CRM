// GET /api/instagram/callback — Instagram regresa aquí con ?code=…&state=…
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { encrypt } from "@/lib/whatsapp/encryption";
import {
  IG_STATE_COOKIE,
  exchangeInstagramCode,
  getAuthorizedInstagramIds,
  getInstagramAccount,
  igEnv,
  igRedirectUri,
  subscribeInstagramWebhooks,
} from "@/lib/instagram/login";

export const dynamic = "force-dynamic";

function back(request: Request, error?: string) {
  const url = new URL("/settings?tab=meta", request.url);
  if (error) url.searchParams.set("ig_error", error);
  else url.searchParams.set("ig_connected", "1");
  return NextResponse.redirect(url);
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  if (searchParams.get("error")) return back(request, "cancelled");
  if (!code || !state) return back(request, "missing_code");
  if (!igEnv().ready) return back(request, "not_configured");

  const cookieStore = await cookies();
  const expected = cookieStore.get(IG_STATE_COOKIE)?.value;
  cookieStore.delete(IG_STATE_COOKIE);
  if (!expected || expected !== state) return back(request, "bad_state");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  const { data: profile } = await supabase
    .from("profiles")
    .select("account_id, account_role")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!profile?.account_id || (profile.account_role !== "owner" && profile.account_role !== "admin")) {
    return back(request, "forbidden");
  }

  try {
    // Instagram agrega "#_" al code a veces.
    const { token, expiresAt } = await exchangeInstagramCode(code.replace(/#_$/, ""), igRedirectUri(request.url));
    const ids = await getAuthorizedInstagramIds(token);
    if (!ids.length) return back(request, "no_instagram");
    const me = await getInstagramAccount(ids[0], token);
    const subscribed = await subscribeInstagramWebhooks(me.id, token);

    const db = createServiceClient();
    // Una cuenta de IG sólo puede estar en una empresa.
    const { data: other } = await db
      .from("meta_connections")
      .select("account_id")
      .eq("instagram_account_id", me.id)
      .maybeSingle();
    if (other && other.account_id !== profile.account_id) return back(request, "in_use");

    const row = {
      account_id: profile.account_id,
      user_id: user.id,
      page_id: `iglogin:${me.id}`,
      page_name: me.username ? `@${me.username}` : "Instagram",
      instagram_account_id: me.id,
      instagram_username: me.username ?? null,
      page_access_token: encrypt(token),
      instagram_token_expires_at: expiresAt ? expiresAt.toISOString() : null,
      instagram_via: "unified_login",
      messenger_enabled: false,
      instagram_enabled: true,
      status: "connected",
      last_error: subscribed ? null : "No se pudo suscribir el webhook de Instagram",
      connected_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const { error } = await db.from("meta_connections").upsert(row, { onConflict: "page_id" });
    if (error) {
      console.error("[instagram/callback] save failed:", error);
      return back(request, "save_failed");
    }
    return back(request);
  } catch (e) {
    console.error("[instagram/callback]", e);
    return back(request, "exchange_failed");
  }
}
