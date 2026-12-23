// GET /api/instagram/connect — Instagram sin página (inicio de sesión unificado de Meta). Admin+.
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomBytes } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { IG_STATE_COOKIE, igAuthorizeUrl, igEnv } from "@/lib/instagram/login";

export const dynamic = "force-dynamic";

function back(request: Request, error: string) {
  const url = new URL("/settings?tab=meta", request.url);
  url.searchParams.set("ig_error", error);
  return NextResponse.redirect(url);
}

export async function GET(request: Request) {
  const { ready } = igEnv();
  if (!ready) return back(request, "not_configured");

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

  const state = randomBytes(32).toString("hex");
  (await cookies()).set(IG_STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });

  return NextResponse.redirect(igAuthorizeUrl(request.url, state));
}
