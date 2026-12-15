// POST /api/push/dispatch — lo llama la base de datos (pg_net) cuando entra
// un mensaje de cliente o una notificación de asignación. Protegido con
// PUSH_DISPATCH_SECRET. Envía el push a los dispositivos del asesor.
import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { createServiceClient } from "@/lib/supabase/service";
import { sendPush, type PushSub } from "@/lib/push/webpush";

export const dynamic = "force-dynamic";

function authorized(req: Request) {
  const secret = process.env.PUSH_DISPATCH_SECRET;
  const got = req.headers.get("x-push-secret") ?? "";
  if (!secret || got.length !== secret.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(secret));
}

interface Body {
  kind?: "message" | "notification";
  id?: string;
}

export async function POST(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = (await request.json().catch(() => ({}))) as Body;
  if (!b.id || (b.kind !== "message" && b.kind !== "notification")) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  const db = createServiceClient();

  let accountId: string | null = null;
  let recipients: string[] = [];
  let title = "";
  let body = "";
  let url = "/inbox";
  let tag = "";

  if (b.kind === "message") {
    const { data: m } = await db
      .from("messages")
      .select("id, sender_type, content_text, conversation_id")
      .eq("id", b.id)
      .maybeSingle();
    if (!m || m.sender_type !== "customer") return NextResponse.json({ skipped: true });
    const { data: conv } = await db
      .from("conversations")
      .select("id, account_id, assigned_agent_id, contact:contacts(name, phone)")
      .eq("id", m.conversation_id)
      .maybeSingle();
    if (!conv) return NextResponse.json({ skipped: true });
    accountId = conv.account_id;
    const c = (conv as unknown as { contact?: { name?: string; phone?: string } }).contact;
    title = c?.name || c?.phone || "Nuevo mensaje";
    body = (m.content_text as string | null)?.slice(0, 180) || "📎 Archivo adjunto";
    url = `/inbox?c=${conv.id}`;
    tag = `conv-${conv.id}`;
    if (conv.assigned_agent_id) {
      recipients = [conv.assigned_agent_id];
    } else {
      const { data: members } = await db
        .from("profiles")
        .select("user_id, account_role")
        .eq("account_id", conv.account_id);
      recipients = (members ?? []).filter((p) => p.account_role !== "viewer").map((p) => p.user_id);
    }
  } else {
    const { data: n } = await db
      .from("notifications")
      .select("id, account_id, user_id, title, body, conversation_id")
      .eq("id", b.id)
      .maybeSingle();
    if (!n) return NextResponse.json({ skipped: true });
    accountId = n.account_id;
    recipients = [n.user_id];
    title = n.title;
    body = n.body ?? "";
    url = n.conversation_id ? `/inbox?c=${n.conversation_id}` : "/notifications";
    tag = `notif-${n.id}`;
  }

  if (!recipients.length) return NextResponse.json({ sent: 0 });
  const { data: subs } = await db
    .from("push_subscriptions")
    .select("endpoint, p256dh, auth")
    .eq("account_id", accountId)
    .in("user_id", recipients);

  let sent = 0;
  await Promise.all(
    (subs ?? []).map(async (s: PushSub) => {
      try {
        const status = await sendPush(s, { title, body, url, tag });
        if (status === 404 || status === 410) {
          await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
        } else if (status < 300) sent++;
        else console.warn("[push] status", status);
      } catch (e) {
        console.error("[push] error", e);
      }
    }),
  );
  return NextResponse.json({ sent });
}
