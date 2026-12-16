// GET /api/appointments/slots?type_id=…&day=YYYY-MM-DD
import { NextResponse } from "next/server";
import { getCurrentAccount, toErrorResponse } from "@/lib/auth/account";
import { slotsFor } from "@/lib/appointments/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const ctx = await getCurrentAccount();
    const u = new URL(request.url);
    const typeId = u.searchParams.get("type_id") ?? "";
    const day = u.searchParams.get("day") ?? "";
    if (!typeId || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
    }
    const { slots } = await slotsFor(ctx.supabase, ctx.accountId, typeId, day);
    return NextResponse.json({ slots });
  } catch (err) {
    return toErrorResponse(err);
  }
}
