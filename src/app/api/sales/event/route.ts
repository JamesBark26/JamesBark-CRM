// POST /api/sales/event { conversation_id, event: "product_sent" }
import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { applySalesRule } from "@/lib/sales/rules";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const ctx = await requireRole("agent");
    const body = (await request.json().catch(() => ({}))) as {
      conversation_id?: string;
      event?: string;
    };
    if (!body.conversation_id || body.event !== "product_sent") {
      return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
    }
    const result = await applySalesRule(ctx.supabase, {
      accountId: ctx.accountId,
      userId: ctx.userId,
      conversationId: body.conversation_id,
      event: "product_sent",
    });
    return NextResponse.json({ result });
  } catch (err) {
    return toErrorResponse(err);
  }
}
