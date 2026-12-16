// POST /api/meta/forwards — (sólo en el CRM hub) otro CRM registra sus
// páginas / cuentas de Instagram / WABA para recibir sus webhooks.
import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

const CHANNELS = ["messenger", "instagram", "whatsapp"];

export async function POST(request: Request) {
  const secret = process.env.META_FORWARD_HUB_SECRET;
  const got = request.headers.get("x-hub-secret") ?? "";
  if (!secret || got.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(secret))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const b = (await request.json().catch(() => ({}))) as {
    entries?: { object_id?: string; channel?: string; target_url?: string }[];
    label?: string | null;
  };
  const rows = (b.entries ?? [])
    .filter(
      (e) =>
        typeof e.object_id === "string" &&
        /^\d{5,30}$/.test(e.object_id) &&
        CHANNELS.includes(e.channel ?? "") &&
        typeof e.target_url === "string" &&
        /^https:\/\/[^\s]+\/api\/(meta|whatsapp)\/webhook$/.test(e.target_url),
    )
    .map((e) => ({
      object_id: e.object_id!,
      channel: e.channel!,
      target_url: e.target_url!,
      label: b.label?.slice(0, 120) ?? null,
      updated_at: new Date().toISOString(),
    }));
  if (!rows.length) return NextResponse.json({ error: "nada que registrar" }, { status: 400 });

  // Un id que ya es de este mismo CRM no se reenvía a otro.
  const db = createServiceClient();
  const ids = rows.map((r) => r.object_id);
  const [{ data: pages }, { data: igs }, { data: wabas }] = await Promise.all([
    db.from("meta_connections").select("page_id").in("page_id", ids),
    db.from("meta_connections").select("instagram_account_id").in("instagram_account_id", ids),
    db.from("whatsapp_config").select("waba_id").in("waba_id", ids),
  ]);
  const mine = new Set([
    ...(pages ?? []).map((p) => p.page_id),
    ...(igs ?? []).map((p) => p.instagram_account_id),
    ...(wabas ?? []).map((w) => w.waba_id),
  ]);
  const ok = rows.filter((r) => !mine.has(r.object_id));
  if (ok.length) {
    const { error } = await db.from("webhook_forwards").upsert(ok, { onConflict: "object_id" });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ registered: ok.length, skipped: rows.length - ok.length });
}
