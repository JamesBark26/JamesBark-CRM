// Reglas fijas del embudo: mueven la tarjeta (deal) de una conversación
// a la etapa configurada cuando ocurre un evento. Sólo avanzan, nunca
// regresan una tarjeta a una etapa anterior.
import type { SupabaseClient } from "@supabase/supabase-js";

export type SalesEvent = "product_sent" | "order_created";

interface Cfg {
  enabled: boolean;
  pipeline_id: string | null;
  new_stage_id: string | null;
  product_sent_stage_id: string | null;
  order_stage_id: string | null;
}

export async function applySalesRule(
  db: SupabaseClient,
  args: {
    accountId: string;
    userId: string;
    conversationId: string;
    event: SalesEvent;
    value?: number;
  },
): Promise<string> {
  const { data: cfg } = await db
    .from("sales_automation")
    .select("enabled, pipeline_id, new_stage_id, product_sent_stage_id, order_stage_id")
    .eq("account_id", args.accountId)
    .maybeSingle<Cfg>();
  if (!cfg?.enabled || !cfg.pipeline_id) return "automation off";

  const targetId = args.event === "order_created" ? cfg.order_stage_id : cfg.product_sent_stage_id;

  const { data: stages } = await db
    .from("pipeline_stages")
    .select("id, position")
    .eq("pipeline_id", cfg.pipeline_id)
    .order("position");
  if (!stages?.length) return "no stages";
  const pos = new Map(stages.map((s) => [s.id as string, s.position as number]));

  const { data: deal } = await db
    .from("deals")
    .select("id, stage_id, value, status")
    .eq("account_id", args.accountId)
    .eq("conversation_id", args.conversationId)
    .eq("pipeline_id", cfg.pipeline_id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (args.event === "order_created" && args.value != null) patch.value = args.value;

  if (!deal) {
    // Conversación anterior a la automatización: se crea su tarjeta.
    const { data: conv } = await db
      .from("conversations")
      .select("contact_id, channel, assigned_agent_id, contact:contacts(name, phone)")
      .eq("id", args.conversationId)
      .eq("account_id", args.accountId)
      .maybeSingle();
    if (!conv) return "no conversation";
    const c = (conv as unknown as { contact?: { name?: string; phone?: string } }).contact;
    const stageId =
      (targetId && pos.has(targetId) ? targetId : null) ??
      (cfg.new_stage_id && pos.has(cfg.new_stage_id) ? cfg.new_stage_id : null) ??
      (stages[0].id as string);
    let assignee: string | null = null;
    if (conv.assigned_agent_id) {
      const { data: p } = await db.from("profiles").select("id").eq("user_id", conv.assigned_agent_id).maybeSingle();
      assignee = p?.id ?? null;
    }
    const { data: acc } = await db.from("accounts").select("default_currency").eq("id", args.accountId).maybeSingle();
    await db.from("deals").insert({
      user_id: args.userId,
      account_id: args.accountId,
      pipeline_id: cfg.pipeline_id,
      stage_id: stageId,
      contact_id: conv.contact_id,
      conversation_id: args.conversationId,
      title: c?.name || c?.phone || "Lead",
      value: args.event === "order_created" ? (args.value ?? 0) : 0,
      currency: acc?.default_currency ?? "GTQ",
      status: "open",
      assigned_to: assignee,
      source_channel: conv.channel ?? "whatsapp",
    });
    return "deal created";
  }

  if (deal.status !== "open") {
    if (patch.value != null) await db.from("deals").update(patch).eq("id", deal.id);
    return "deal closed";
  }

  if (targetId && pos.has(targetId)) {
    const from = pos.get(deal.stage_id) ?? -1;
    const to = pos.get(targetId)!;
    if (to > from) patch.stage_id = targetId;
  }
  await db.from("deals").update(patch).eq("id", deal.id);
  return patch.stage_id ? "moved" : "updated";
}
