// POST /api/appointments/cron — lo llama pg_cron cada 5 minutos.
// Envía los recordatorios de citas por el chat del cliente.
import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { createServiceClient } from "@/lib/supabase/service";
import { sendMessageToConversation } from "@/lib/whatsapp/send-message";
import { reminderText } from "@/lib/appointments/time";
import { loadSettings } from "@/lib/appointments/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: Request) {
  const secret = process.env.PUSH_DISPATCH_SECRET;
  const got = req.headers.get("x-push-secret") ?? "";
  if (!secret || got.length !== secret.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(secret));
}

export async function POST(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const db = createServiceClient();
  const now = Date.now();
  const { data: appts } = await db
    .from("appointments")
    .select("id, account_id, conversation_id, contact_id, starts_at, reminders_sent, type:appointment_types(name)")
    .eq("status", "confirmed")
    .gt("starts_at", new Date(now).toISOString())
    .lt("starts_at", new Date(now + 169 * 3600_000).toISOString())
    .limit(200);

  const settingsCache = new Map<string, Awaited<ReturnType<typeof loadSettings>>>();
  let sent = 0;
  for (const a of appts ?? []) {
    let s = settingsCache.get(a.account_id);
    if (!s) {
      s = await loadSettings(db, a.account_id);
      settingsCache.set(a.account_id, s);
    }
    const hoursLeft = (new Date(a.starts_at).getTime() - now) / 3600_000;
    const done = new Set<number>(a.reminders_sent ?? []);
    // El recordatorio más cercano que ya toca y no se ha enviado.
    const due = (s.reminder_hours ?? []).filter((h) => hoursLeft <= h && !done.has(h)).sort((x, y) => x - y)[0];
    if (due == null) continue;

    // Marca como enviados ese y los mayores (para no mandar dos seguidos).
    const mark = [...done, ...(s.reminder_hours ?? []).filter((h) => h >= due)];
    await db.from("appointments").update({ reminders_sent: [...new Set(mark)] }).eq("id", a.id);

    let convId = a.conversation_id as string | null;
    if (!convId && a.contact_id) {
      const { data: c } = await db
        .from("conversations")
        .select("id")
        .eq("account_id", a.account_id)
        .eq("contact_id", a.contact_id)
        .order("last_message_at", { ascending: false, nullsFirst: false })
        .limit(1)
        .maybeSingle();
      convId = c?.id ?? null;
    }
    if (!convId) continue;
    const typeName = (a as unknown as { type?: { name?: string } }).type?.name ?? "Cita";
    try {
      await sendMessageToConversation(db, a.account_id, {
        conversationId: convId,
        messageType: "text",
        contentText: reminderText({ starts_at: a.starts_at, type_name: typeName, business: s.business_name }, s.timezone, due),
      });
      sent++;
    } catch (e) {
      // Fuera de la ventana de 24 h de WhatsApp no se puede enviar texto libre.
      console.warn("[appointments/cron] recordatorio no enviado", a.id, e instanceof Error ? e.message : e);
    }
  }
  return NextResponse.json({ checked: appts?.length ?? 0, sent });
}
