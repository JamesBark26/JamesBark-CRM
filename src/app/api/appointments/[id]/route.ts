// PATCH /api/appointments/:id { status?, day?, time?, assigned_user?, notes? }
import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { zonedToUtc } from "@/lib/appointments/time";
import { loadSettings } from "@/lib/appointments/server";

export const dynamic = "force-dynamic";

const STATUSES = ["confirmed", "cancelled", "done", "no_show"];

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await requireRole("agent");
    const db = ctx.supabase;
    const b = (await request.json()) as Record<string, unknown>;
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof b.status === "string" && STATUSES.includes(b.status)) patch.status = b.status;
    if (typeof b.notes === "string") patch.notes = b.notes.slice(0, 1000);
    if (typeof b.assigned_user === "string" || b.assigned_user === null) patch.assigned_user = b.assigned_user;
    if (typeof b.day === "string" && typeof b.time === "string") {
      const { data: a } = await db
        .from("appointments")
        .select("starts_at, ends_at")
        .eq("id", id)
        .eq("account_id", ctx.accountId)
        .maybeSingle();
      if (!a) return NextResponse.json({ error: "No encontrada" }, { status: 404 });
      const s = await loadSettings(db, ctx.accountId);
      const dur = new Date(a.ends_at).getTime() - new Date(a.starts_at).getTime();
      const start = zonedToUtc(b.day, b.time, s.timezone);
      patch.starts_at = start.toISOString();
      patch.ends_at = new Date(start.getTime() + dur).toISOString();
      patch.reminders_sent = [];
    }
    const { data, error } = await db
      .from("appointments")
      .update(patch)
      .eq("id", id)
      .eq("account_id", ctx.accountId)
      .select("id, status, starts_at, ends_at")
      .maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: "No encontrada" }, { status: 404 });
    return NextResponse.json({ appointment: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}
