// Super Admin de la plataforma (multimarca). Exige verificación en dos
// pasos (sesión AAL2) para todo lo que toca otras empresas.
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

export class PlatformError extends Error {
  constructor(
    public status: number,
    public code: "unauthorized" | "forbidden" | "mfa_required",
    message: string,
  ) {
    super(message);
  }
}

export function platformErrorResponse(err: unknown) {
  if (err instanceof PlatformError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
  }
  console.error("[platform]", err);
  return NextResponse.json({ error: "Error interno" }, { status: 500 });
}

export async function platformStatus() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { user: null, supabase, isAdmin: false, aal2: false, hasFactor: false };
  const db = createServiceClient();
  const { data } = await db.from("platform_admins").select("user_id").eq("user_id", user.id).maybeSingle();
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  return {
    user,
    supabase,
    isAdmin: !!data,
    aal2: aal?.currentLevel === "aal2",
    hasFactor: aal?.nextLevel === "aal2",
  };
}

/** Exige Super Admin con verificación en dos pasos. */
export async function requirePlatformAdmin() {
  const s = await platformStatus();
  if (!s.user) throw new PlatformError(401, "unauthorized", "Inicia sesión");
  if (!s.isAdmin) throw new PlatformError(403, "forbidden", "Solo el Super Admin puede hacer esto");
  if (!s.aal2) throw new PlatformError(403, "mfa_required", "Confirma tu código de verificación en dos pasos");
  return { userId: s.user.id, db: createServiceClient() };
}

export async function audit(actor: string, action: string, accountId: string | null, details?: unknown) {
  await createServiceClient()
    .from("platform_audit_log")
    .insert({ actor_user_id: actor, action, account_id: accountId, details: details ?? null });
}

/** Mueve al Super Admin a la empresa indicada. */
export async function switchToAccount(userId: string, accountId: string) {
  const db = createServiceClient();
  const { data: acc } = await db.from("accounts").select("id, owner_user_id").eq("id", accountId).maybeSingle();
  if (!acc) throw new PlatformError(404, "forbidden", "Empresa no encontrada");
  const role = acc.owner_user_id === userId ? "owner" : "admin";
  const { error } = await db
    .from("profiles")
    .update({ account_id: accountId, account_role: role, updated_at: new Date().toISOString() })
    .eq("user_id", userId);
  if (error) throw error;
  await audit(userId, "switch_account", accountId);
}
