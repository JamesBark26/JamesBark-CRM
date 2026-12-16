// GET  /api/appointments?from=ISO&to=ISO[&conversation_id=]
// POST /api/appointments — el asesor agenda una cita (desde el chat o el calendario)
import { NextResponse } from "next/server";
import { getCurrentAccount, requireRole, toErrorResponse } from "@/lib/auth/account";
import { confirmationText, zonedToUtc } from "@/lib/appointments/time";
import { APPT_COLS, loadSettings, slotStillFree } from "@/lib/appointments/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const ctx = await getCurrentAccount();
    const u = new URL(request.url);
    let q = ctx.supabase
      .from("appointments")
      .select(APPT_COLS)
      .eq("account_id", ctx.accountId)
      .order("starts_at")
      .limit(500);
    const from = u.searchParams.get("from");
    const to = u.searchParams.get("to");
    const conv = u.searchParams.get("conversation_id");
    if (from) q = q.gte("starts_at", from);
    if (to) q = q.lt("starts_at", to);
    if (conv) q = q.eq("conversation_id", conv);
    const { data, error } = await q;
    if (error) throw error;
    return NextResponse.json({ appointments: data ?? [] });
  } catch (err) {
    return toErrorResponse(err);
  }
}

interface Body {
  type_id?: string;
  day?: string; // YYYY-MM-DD
  time?: string; // HH:MM
  conversation_id?: string | null;
  assigned_user?: string | null;
  notes?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  force?: boolean;
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole("agent");
    const db = ctx.supabase;
    const b = (await request.json()) as Body;
    if (!b.type_id || !/^\d{4}-\d{2}-\d{2}$/.test(b.day ?? "") || !/^\d{2}:\d{2}$/.test(b.time ?? "")) {
      return NextResponse.json({ error: "Elige tipo, fecha y hora" }, { status: 400 });
    }
    const s = await loadSettings(db, ctx.accountId);
    const { data: type } = await db
      .from("appointment_types")
      .select("id, name, duration_min")
      .eq("id", b.type_id)
      .eq("account_id", ctx.accountId)
      .maybeSingle();
    if (!type) return NextResponse.json({ error: "Tipo de cita no válido" }, { status: 400 });

    const start = zonedToUtc(b.day!, b.time!, s.timezone);
    const end = new Date(start.getTime() + type.duration_min * 60000);
    if (!b.force && !(await slotStillFree(db, ctx.accountId, start, end, s.capacity))) {
      return NextResponse.json({ error: "Ese horario ya está ocupado", code: "busy" }, { status: 409 });
    }

    let contactId: string | null = null;
    let name = b.customer_name ?? null;
    let phone = b.customer_phone ?? null;
    let assigned = b.assigned_user ?? null;
    if (b.conversation_id) {
      const { data: conv } = await db
        .from("conversations")
        .select("contact_id, assigned_agent_id, contact:contacts(name, phone)")
        .eq("id", b.conversation_id)
        .eq("account_id", ctx.accountId)
        .maybeSingle();
      if (!conv) return NextResponse.json({ error: "Chat no encontrado" }, { status: 404 });
      const c = (conv as unknown as { contact?: { name?: string; phone?: string } }).contact;
      contactId = conv.contact_id;
      name ??= c?.name ?? null;
      phone ??= c?.phone ?? null;
      assigned ??= conv.assigned_agent_id ?? ctx.userId;
    }

    const { data, error } = await db
      .from("appointments")
      .insert({
        account_id: ctx.accountId,
        type_id: type.id,
        contact_id: contactId,
        conversation_id: b.conversation_id ?? null,
        assigned_user: assigned ?? ctx.userId,
        starts_at: start.toISOString(),
        ends_at: end.toISOString(),
        customer_name: name,
        customer_phone: phone,
        notes: b.notes?.slice(0, 1000) || null,
        source: "agent",
        created_by: ctx.userId,
      })
      .select(APPT_COLS)
      .single();
    if (error) throw error;

    const message = confirmationText(
      { starts_at: data.starts_at, type_name: type.name, business: s.business_name, name: name?.split(" ")[0] },
      s.timezone,
    );
    return NextResponse.json({ appointment: data, message }, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
