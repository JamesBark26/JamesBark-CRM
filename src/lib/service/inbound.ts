// Atención al cliente al recibir un mensaje de WhatsApp:
//  1) si hay encuesta pendiente y el cliente responde 1-5 → guarda la nota y agradece.
//  2) si está fuera de horario → manda el mensaje de ausencia (máx. 1 cada 12 h por chat),
//     salvo que el agente de IA ya esté respondiendo solo.
// Devuelve true si el mensaje ya quedó atendido (para que la IA no conteste encima).
import { createServiceClient } from "@/lib/supabase/service";
import { engineSendText } from "@/lib/flows/meta-send";

export async function handleServiceInbound(args: {
  accountId: string;
  conversationId: string;
  contactId: string;
  userId: string;
  text: string;
}): Promise<boolean> {
  try {
    const db = createServiceClient();
    const [{ data: cfg }, { data: conv }] = await Promise.all([
      db.from("sales_automation").select("away_enabled, away_message, csat_enabled").eq("account_id", args.accountId).maybeSingle(),
      db.from("conversations").select("away_sent_at, csat_requested_at, csat_score").eq("id", args.conversationId).maybeSingle(),
    ]);
    if (!cfg || !conv) return false;
    const send = (text: string) =>
      engineSendText({ accountId: args.accountId, userId: args.userId, conversationId: args.conversationId, contactId: args.contactId, text });

    // 1) Respuesta a la encuesta (válida 48 h).
    const score = /^\s*([1-5])\s*(?:[⭐️★]*)\s*$/.exec(args.text)?.[1];
    if (
      score &&
      conv.csat_requested_at &&
      conv.csat_score == null &&
      Date.parse(conv.csat_requested_at) > Date.now() - 48 * 3600_000
    ) {
      await db.from("conversations").update({ csat_score: Number(score), csat_at: new Date().toISOString() }).eq("id", args.conversationId);
      await send(Number(score) >= 4 ? "¡Muchas gracias por tu calificación! 🙌" : "Gracias por tu respuesta. Vamos a mejorar. 🙏");
      return true;
    }

    // 2) Fuera de horario.
    if (cfg.away_enabled && cfg.away_message?.trim()) {
      if (conv.away_sent_at && Date.parse(conv.away_sent_at) > Date.now() - 12 * 3600_000) return false;
      const { data: open } = await db.rpc("account_is_open", { p_account: args.accountId });
      if (open === false) {
        const { data: ai } = await db.from("ai_configs").select("is_active, auto_reply_enabled").eq("account_id", args.accountId).maybeSingle();
        if (ai?.is_active && ai?.auto_reply_enabled) return false;
        await db.from("conversations").update({ away_sent_at: new Date().toISOString() }).eq("id", args.conversationId);
        await send(cfg.away_message.trim());
      }
    }
    return false;
  } catch (err) {
    console.error("[atencion] inbound hook failed:", err);
    return false;
  }
}

/** Envía la encuesta de satisfacción al cerrar un chat de WhatsApp. */
export async function sendCsatSurvey(accountId: string, conversationId: string, userId: string) {
  const db = createServiceClient();
  const [{ data: cfg }, { data: conv }] = await Promise.all([
    db.from("sales_automation").select("csat_enabled, csat_message").eq("account_id", accountId).maybeSingle(),
    db.from("conversations").select("contact_id, channel, csat_requested_at, account_id").eq("id", conversationId).maybeSingle(),
  ]);
  if (!cfg?.csat_enabled || !conv || conv.account_id !== accountId) return { sent: false };
  if ((conv.channel ?? "whatsapp") !== "whatsapp") return { sent: false };
  if (conv.csat_requested_at && Date.parse(conv.csat_requested_at) > Date.now() - 24 * 3600_000) return { sent: false };
  await engineSendText({ accountId, userId, conversationId, contactId: conv.contact_id, text: cfg.csat_message });
  await db.from("conversations").update({ csat_requested_at: new Date().toISOString(), csat_score: null, csat_at: null }).eq("id", conversationId);
  return { sent: true };
}
