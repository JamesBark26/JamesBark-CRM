// Reserva pública (sin sesión).
// GET  /api/public/booking/:slug — nombre del negocio y tipos de cita
// POST /api/public/booking/:slug { type_id, day, time, name, phone, notes, website }
import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { normalizePhone } from "@/lib/whatsapp/phone-utils";
import { availableSlots, formatWhen, zonedToUtc } from "@/lib/appointments/time";
import { busyForDay, loadSettings, slotStillFree } from "@/lib/appointments/server";
import { sendPush, type PushSub } from "@/lib/push/webpush";

export const dynamic = "force-dynamic";

async function accountBySlug(slug: string) {
  const db = createServiceClient();
  const { data } = await db
    .from("booking_settings")
    .select("account_id, public_enabled")
    .eq("slug", slug.toLowerCase())
    .maybeSingle();
  if (!data?.public_enabled) return null;
  return data.account_id as string;
}

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const accountId = await accountBySlug(slug);
  if (!accountId) return NextResponse.json({ error: "No disponible" }, { status: 404 });
  const db = createServiceClient();
  const s = await loadSettings(db, accountId);
  const { data: types } = await db
    .from("appointment_types")
    .select("id, name, duration_min, color, description")
    .eq("account_id", accountId)
    .eq("active", true)
    .order("position");
  return NextResponse.json({
    business_name: s.business_name,
    timezone: s.timezone,
    max_days_ahead: s.max_days_ahead,
    open_days: Object.keys(s.hours).map(Number),
    types: types ?? [],
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const accountId = await accountBySlug(slug);
  if (!accountId) return NextResponse.json({ error: "No disponible" }, { status: 404 });
  const b = (await request.json().catch(() => ({}))) as Record<string, string | undefined>;
  if (b.website) return NextResponse.json({ ok: true }); // trampa anti-bots

  const name = (b.name ?? "").trim().slice(0, 100);
  let phone = normalizePhone(b.phone ?? "");
  if (phone.length === 8) phone = `502${phone}`; // número local de Guatemala
  if (!name || phone.length < 8) {
    return NextResponse.json({ error: "Escribe tu nombre y un teléfono válido" }, { status: 400 });
  }
  if (!b.type_id || !/^\d{4}-\d{2}-\d{2}$/.test(b.day ?? "") || !/^\d{2}:\d{2}$/.test(b.time ?? "")) {
    return NextResponse.json({ error: "Elige servicio, fecha y hora" }, { status: 400 });
  }

  const db = createServiceClient();
  const s = await loadSettings(db, accountId);
  const { data: type } = await db
    .from("appointment_types")
    .select("id, name, duration_min, active")
    .eq("id", b.type_id)
    .eq("account_id", accountId)
    .maybeSingle();
  if (!type?.active) return NextResponse.json({ error: "Servicio no disponible" }, { status: 400 });

  // El horario debe seguir disponible.
  const busy = await busyForDay(db, accountId, b.day!, s.timezone);
  if (!availableSlots(s, b.day!, type.duration_min, busy).includes(b.time!)) {
    return NextResponse.json({ error: "Ese horario ya no está disponible, elige otro" }, { status: 409 });
  }
  const start = zonedToUtc(b.day!, b.time!, s.timezone);
  const end = new Date(start.getTime() + type.duration_min * 60000);
  if (!(await slotStillFree(db, accountId, start, end, s.capacity))) {
    return NextResponse.json({ error: "Ese horario ya no está disponible, elige otro" }, { status: 409 });
  }

  // Contacto y chat existentes por teléfono (si ya escribió antes).
  const { data: contacts } = await db
    .from("contacts")
    .select("id, phone")
    .eq("account_id", accountId)
    .ilike("phone", `%${phone.slice(-8)}`)
    .limit(5);
  const contact = (contacts ?? []).find((c) => normalizePhone(c.phone ?? "").endsWith(phone.slice(-8))) ?? null;
  let conversationId: string | null = null;
  let assigned: string | null = null;
  if (contact) {
    const { data: conv } = await db
      .from("conversations")
      .select("id, assigned_agent_id")
      .eq("account_id", accountId)
      .eq("contact_id", contact.id)
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
    conversationId = conv?.id ?? null;
    assigned = conv?.assigned_agent_id ?? null;
  }

  const { data: appt, error } = await db
    .from("appointments")
    .insert({
      account_id: accountId,
      type_id: type.id,
      contact_id: contact?.id ?? null,
      conversation_id: conversationId,
      assigned_user: assigned,
      starts_at: start.toISOString(),
      ends_at: end.toISOString(),
      customer_name: name,
      customer_phone: phone,
      notes: (b.notes ?? "").slice(0, 500) || null,
      source: "link",
    })
    .select("id")
    .single();
  if (error) {
    console.error("[booking] insert", error);
    return NextResponse.json({ error: "No se pudo reservar, intenta de nuevo" }, { status: 500 });
  }

  // Aviso push al equipo.
  try {
    const { date, time } = formatWhen(start.toISOString(), s.timezone);
    let q = db.from("push_subscriptions").select("endpoint, p256dh, auth").eq("account_id", accountId);
    if (assigned) q = q.eq("user_id", assigned);
    const { data: subs } = await q;
    await Promise.all(
      (subs ?? []).map((sub: PushSub) =>
        sendPush(sub, {
          title: `📅 Nueva cita: ${name}`,
          body: `${type.name} · ${date} ${time}`,
          url: "/calendar",
          tag: `appt-${appt.id}`,
        }).catch(() => 0),
      ),
    );
  } catch {
    /* noop */
  }

  const { date, time } = formatWhen(start.toISOString(), s.timezone);
  return NextResponse.json({ ok: true, type: type.name, date, time, business: s.business_name });
}
