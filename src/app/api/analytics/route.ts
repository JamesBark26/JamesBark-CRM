// GET /api/analytics?from=ISO&to=ISO&channel= — métricas de la empresa actual. Admin+.
import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const ctx = await requireRole("admin");
    const u = new URL(request.url);
    const to = u.searchParams.get("to") ? new Date(u.searchParams.get("to")!) : new Date();
    const from = u.searchParams.get("from")
      ? new Date(u.searchParams.get("from")!)
      : new Date(to.getTime() - 30 * 86_400_000);
    if (isNaN(from.getTime()) || isNaN(to.getTime()) || from >= to) {
      return NextResponse.json({ error: "Rango de fechas inválido" }, { status: 400 });
    }
    const channel = u.searchParams.get("channel");
    const db = createServiceClient();
    const { data: tzRow } = await db.from("booking_settings").select("timezone").eq("account_id", ctx.accountId).maybeSingle();
    const { data, error } = await db.rpc("crm_analytics", {
      p_account: ctx.accountId,
      p_from: from.toISOString(),
      p_to: to.toISOString(),
      p_channel: channel && ["whatsapp", "messenger", "instagram"].includes(channel) ? channel : null,
      p_tz: tzRow?.timezone ?? "America/Guatemala",
    });
    if (error) throw error;
    const { data: csat } = await db.rpc("crm_csat", {
      p_account: ctx.accountId,
      p_from: from.toISOString(),
      p_to: to.toISOString(),
    });
    return NextResponse.json({ ...(data as object), csat: csat ?? null });
  } catch (err) {
    return toErrorResponse(err);
  }
}
