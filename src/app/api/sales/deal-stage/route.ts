// POST /api/sales/deal-stage { conversation_id, pipeline_id, stage_id }
// Mueve la tarjeta de un chat a una etapa (o la crea si el chat no tiene).
import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const ctx = await requireRole("agent");
    const db = ctx.supabase;
    const b = (await request.json().catch(() => ({}))) as {
      conversation_id?: string;
      pipeline_id?: string;
      stage_id?: string;
    };
    if (!b.conversation_id || !b.pipeline_id || !b.stage_id) {
      return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
    }
    const { data: stage } = await db
      .from("pipeline_stages")
      .select("id, pipeline_id")
      .eq("id", b.stage_id)
      .eq("pipeline_id", b.pipeline_id)
      .maybeSingle();
    if (!stage) return NextResponse.json({ error: "Etapa no válida" }, { status: 400 });

    const { data: deal } = await db
      .from("deals")
      .select("id")
      .eq("account_id", ctx.accountId)
      .eq("pipeline_id", b.pipeline_id)
      .eq("conversation_id", b.conversation_id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (deal) {
      const { error } = await db
        .from("deals")
        .update({ stage_id: b.stage_id, updated_at: new Date().toISOString() })
        .eq("id", deal.id);
      if (error) throw error;
      return NextResponse.json({ id: deal.id });
    }

    const { data: conv } = await db
      .from("conversations")
      .select("contact_id, channel, assigned_agent_id, contact:contacts(name, phone)")
      .eq("id", b.conversation_id)
      .eq("account_id", ctx.accountId)
      .maybeSingle();
    if (!conv) return NextResponse.json({ error: "Chat no encontrado" }, { status: 404 });
    const c = (conv as unknown as { contact?: { name?: string; phone?: string } }).contact;
    let assignee: string | null = null;
    if (conv.assigned_agent_id) {
      const { data: p } = await db.from("profiles").select("id").eq("user_id", conv.assigned_agent_id).maybeSingle();
      assignee = p?.id ?? null;
    }
    const { data: acc } = await db.from("accounts").select("default_currency").eq("id", ctx.accountId).maybeSingle();
    const { data: created, error } = await db
      .from("deals")
      .insert({
        user_id: ctx.userId,
        account_id: ctx.accountId,
        pipeline_id: b.pipeline_id,
        stage_id: b.stage_id,
        contact_id: conv.contact_id,
        conversation_id: b.conversation_id,
        title: c?.name || c?.phone || "Lead",
        value: 0,
        currency: acc?.default_currency ?? "GTQ",
        status: "open",
        assigned_to: assignee,
        source_channel: conv.channel ?? "whatsapp",
      })
      .select("id")
      .single();
    if (error) throw error;
    return NextResponse.json({ id: created.id });
  } catch (err) {
    return toErrorResponse(err);
  }
}
