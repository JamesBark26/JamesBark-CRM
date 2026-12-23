// POST /api/service/csat { conversation_id } — envía la encuesta al cerrar el chat.
import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { sendCsatSurvey } from "@/lib/service/inbound";

export async function POST(request: Request) {
  try {
    const ctx = await requireRole("agent");
    const b = (await request.json().catch(() => ({}))) as { conversation_id?: string };
    if (!b.conversation_id) return NextResponse.json({ error: "Falta el chat" }, { status: 400 });
    const r = await sendCsatSurvey(ctx.accountId, b.conversation_id, ctx.userId);
    return NextResponse.json(r);
  } catch (err) {
    return toErrorResponse(err);
  }
}
