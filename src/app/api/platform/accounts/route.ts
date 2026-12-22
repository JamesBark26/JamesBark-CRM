// GET  /api/platform/accounts — todas las empresas con su estado.
// POST /api/platform/accounts { name, currency } — crea una empresa y entra a ella.
import { NextResponse } from "next/server";
import { audit, platformErrorResponse, requirePlatformAdmin, switchToAccount } from "@/lib/platform/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { db } = await requirePlatformAdmin();
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const [{ data: accounts }, { data: profiles }, { data: wa }, { data: meta }, { data: zauru }, { data: convs }, { data: admins }] =
      await Promise.all([
        db.from("accounts").select("id, name, logo_url, status, created_at, default_currency").eq("is_company", true).order("created_at"),
        db.from("profiles").select("account_id, user_id, email, account_role"),
        db.from("whatsapp_config").select("account_id, status, onboarding_method"),
        db.from("meta_connections").select("account_id, status, page_name, instagram_username, messenger_enabled, instagram_enabled"),
        db.from("zauru_settings").select("account_id, enabled"),
        db.from("conversations").select("account_id").gte("last_message_at", since),
        db.from("platform_admins").select("user_id"),
      ]);
    const adminIds = new Set((admins ?? []).map((a) => a.user_id));
    const legacyZauru = process.env.ZAURU_DEFAULT_ACCOUNT_ID;
    const rows = (accounts ?? []).map((a) => {
      const members = (profiles ?? []).filter((p) => p.account_id === a.id && !adminIds.has(p.user_id));
      const w = (wa ?? []).find((x) => x.account_id === a.id);
      const m = (meta ?? []).find((x) => x.account_id === a.id);
      const z = (zauru ?? []).find((x) => x.account_id === a.id);
      return {
        ...a,
        members: members.length,
        owner_email: members.find((p) => p.account_role === "owner")?.email ?? null,
        whatsapp: w?.status === "connected",
        messenger: m?.status === "connected" && m.messenger_enabled,
        instagram: m?.status === "connected" && m.instagram_enabled && !!m.instagram_username,
        page_name: m?.page_name ?? null,
        zauru: z ? z.enabled : legacyZauru === a.id,
        active_chats_30d: (convs ?? []).filter((c) => c.account_id === a.id).length,
      };
    });
    return NextResponse.json({ accounts: rows });
  } catch (err) {
    return platformErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const { userId, db } = await requirePlatformAdmin();
    const b = (await request.json().catch(() => ({}))) as { name?: string; currency?: string };
    const name = (b.name ?? "").trim().slice(0, 100);
    if (!name) return NextResponse.json({ error: "Escribe el nombre de la empresa" }, { status: 400 });
    const currency = /^[A-Z]{3}$/.test(b.currency ?? "") ? b.currency : "GTQ";
    const { data, error } = await db
      .from("accounts")
      .insert({ name, owner_user_id: userId, default_currency: currency })
      .select("id")
      .single();
    if (error) throw error;
    await audit(userId, "create_account", data.id, { name });
    await switchToAccount(userId, data.id);
    return NextResponse.json({ id: data.id }, { status: 201 });
  } catch (err) {
    return platformErrorResponse(err);
  }
}
