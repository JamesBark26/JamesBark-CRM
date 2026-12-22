// GET /api/zauru/settings — configuración de Zauru de la marca (sin el token).
// PUT /api/zauru/settings — guarda la configuración. Admin+.
import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { createServiceClient } from "@/lib/supabase/service";
import { encrypt } from "@/lib/whatsapp/encryption";
import { clearZauruCache, getZauruCreds } from "@/lib/zauru/client";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await requireRole("admin");
    const { data } = await createServiceClient()
      .from("zauru_settings")
      .select("enabled, user_email, user_token, entity_id, entity_name, agency_id, agency_name, payee_id")
      .eq("account_id", ctx.accountId)
      .maybeSingle();
    if (data) {
      const { user_token, ...rest } = data;
      return NextResponse.json({ ...rest, has_token: !!user_token, legacy: false });
    }
    // Marca que aún usa las variables de entorno antiguas.
    const legacy = await getZauruCreds(ctx.accountId);
    return NextResponse.json({
      enabled: !!legacy,
      user_email: legacy?.email ?? "",
      has_token: !!legacy,
      entity_id: legacy?.entityId ?? "",
      entity_name: "",
      agency_id: legacy?.agencyId ?? "",
      agency_name: "",
      payee_id: legacy?.payeeId ?? "",
      legacy: !!legacy,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function PUT(request: Request) {
  try {
    const ctx = await requireRole("admin");
    const b = (await request.json()) as Record<string, unknown>;
    const db = createServiceClient();
    const enabled = b.enabled !== false;
    const email = str(b.user_email);
    const token = str(b.user_token, 300);
    const { data: existing } = await db
      .from("zauru_settings")
      .select("user_token")
      .eq("account_id", ctx.accountId)
      .maybeSingle();
    let encToken = existing?.user_token ?? null;
    if (token) encToken = encrypt(token);
    // Migración desde variables de entorno: conserva el token actual.
    if (!encToken && !existing) {
      const legacy = await getZauruCreds(ctx.accountId);
      if (legacy && legacy.email === email) encToken = encrypt(legacy.token);
    }
    if (enabled && (!email || !encToken)) {
      return NextResponse.json({ error: "Escribe el correo y la API key de Zauru" }, { status: 400 });
    }
    const digits = (v: unknown) => (str(v).match(/^\d+$/) ? str(v) : null);
    const { error } = await db.from("zauru_settings").upsert(
      {
        account_id: ctx.accountId,
        enabled,
        user_email: email || null,
        user_token: encToken,
        entity_id: digits(b.entity_id),
        entity_name: str(b.entity_name) || null,
        agency_id: digits(b.agency_id),
        agency_name: str(b.agency_name) || null,
        payee_id: digits(b.payee_id),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "account_id" },
    );
    if (error) throw error;
    clearZauruCache(ctx.accountId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
