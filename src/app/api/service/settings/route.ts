// GET/PUT /api/service/settings — horario, mensaje fuera de horario,
// reasignación por demora y encuesta de satisfacción.
import { NextResponse } from "next/server";
import { getCurrentAccount, requireRole, toErrorResponse } from "@/lib/auth/account";

export const dynamic = "force-dynamic";
const COLS = "business_hours, timezone, away_enabled, away_message, reassign_minutes, csat_enabled, csat_message, auto_assign, enabled";

export async function GET() {
  try {
    const ctx = await getCurrentAccount();
    const { data } = await ctx.supabase.from("sales_automation").select(COLS).eq("account_id", ctx.accountId).maybeSingle();
    return NextResponse.json({ config: data ?? null });
  } catch (err) {
    return toErrorResponse(err);
  }
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function PUT(request: Request) {
  try {
    const ctx = await requireRole("admin");
    const b = (await request.json()) as Record<string, unknown>;
    const hours: Record<string, [string, string]> = {};
    const raw = (b.business_hours ?? {}) as Record<string, unknown>;
    for (const d of ["0", "1", "2", "3", "4", "5", "6"]) {
      const w = raw[d];
      if (Array.isArray(w) && TIME.test(String(w[0])) && TIME.test(String(w[1])) && String(w[0]) < String(w[1])) {
        hours[d] = [String(w[0]), String(w[1])];
      }
    }
    const rm = b.reassign_minutes == null || b.reassign_minutes === "" ? null : Math.round(Number(b.reassign_minutes));
    const row = {
      account_id: ctx.accountId,
      business_hours: hours,
      timezone: typeof b.timezone === "string" && b.timezone ? b.timezone : "America/Guatemala",
      away_enabled: b.away_enabled === true,
      away_message: String(b.away_message ?? "").slice(0, 1000),
      reassign_minutes: rm != null && rm >= 5 && rm <= 1440 ? rm : null,
      csat_enabled: b.csat_enabled === true,
      csat_message: String(b.csat_message ?? "").slice(0, 1000),
      updated_at: new Date().toISOString(),
    };
    const { error } = await ctx.supabase.from("sales_automation").upsert(row, { onConflict: "account_id" });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
