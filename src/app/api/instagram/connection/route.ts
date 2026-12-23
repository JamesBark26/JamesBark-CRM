// GET    /api/instagram/connection — estado de Instagram sin página de la empresa.
// DELETE /api/instagram/connection — lo desconecta (conversaciones se conservan).
import { NextResponse } from "next/server";
import { getCurrentAccount, requireRole, toErrorResponse } from "@/lib/auth/account";
import { createServiceClient } from "@/lib/supabase/service";
import { igEnv } from "@/lib/instagram/login";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await getCurrentAccount();
    const { data } = await createServiceClient()
      .from("meta_connections")
      .select("instagram_username, instagram_enabled, status, connected_at, instagram_token_expires_at")
      .eq("account_id", ctx.accountId)
      .in("instagram_via", ["instagram_login", "unified_login"])
      .maybeSingle();
    return NextResponse.json({ configured: igEnv().ready, connection: data ?? null });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE() {
  try {
    const ctx = await requireRole("admin");
    const { error } = await createServiceClient()
      .from("meta_connections")
      .delete()
      .eq("account_id", ctx.accountId)
      .in("instagram_via", ["instagram_login", "unified_login"]);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
