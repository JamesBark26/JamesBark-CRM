// GET /api/appointments/settings — configuración, tipos y miembros
// PUT /api/appointments/settings { settings, types: [...] } (admin)
import { NextResponse } from "next/server";
import { getCurrentAccount, requireRole, toErrorResponse } from "@/lib/auth/account";
import { loadSettings } from "@/lib/appointments/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await getCurrentAccount();
    const db = ctx.supabase;
    const [settings, { data: types }, { data: members }] = await Promise.all([
      loadSettings(db, ctx.accountId),
      db.from("appointment_types").select("*").eq("account_id", ctx.accountId).order("position"),
      db.from("profiles").select("user_id, full_name, email, account_role").eq("account_id", ctx.accountId),
    ]);
    return NextResponse.json({
      settings,
      types: types ?? [],
      members: (members ?? []).filter((m) => m.account_role !== "viewer"),
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

interface TypeIn {
  id?: string;
  name?: string;
  duration_min?: number;
  color?: string;
  description?: string | null;
  active?: boolean;
  _delete?: boolean;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function PUT(request: Request) {
  try {
    const ctx = await requireRole("admin");
    const db = ctx.supabase;
    const b = (await request.json()) as { settings?: Record<string, unknown>; types?: TypeIn[] };
    const s = b.settings ?? {};

    const hours: Record<string, [string, string][]> = {};
    if (s.hours && typeof s.hours === "object") {
      for (const [d, ranges] of Object.entries(s.hours as Record<string, unknown>)) {
        if (!/^[0-6]$/.test(d) || !Array.isArray(ranges)) continue;
        const ok = ranges.filter(
          (r): r is [string, string] =>
            Array.isArray(r) && HHMM.test(String(r[0])) && HHMM.test(String(r[1])) && String(r[0]) < String(r[1]),
        );
        if (ok.length) hours[d] = ok;
      }
    }
    const slug =
      typeof s.slug === "string" && s.slug.trim()
        ? s.slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").slice(0, 40)
        : null;
    if (slug && slug.length < 3) return NextResponse.json({ error: "El link debe tener al menos 3 letras" }, { status: 400 });
    const int = (v: unknown, d: number, lo: number, hi: number) =>
      Math.min(hi, Math.max(lo, Math.round(Number(v) || d)));

    const row = {
      account_id: ctx.accountId,
      public_enabled: s.public_enabled === true && !!slug,
      slug,
      business_name: typeof s.business_name === "string" ? s.business_name.slice(0, 120) : null,
      timezone: typeof s.timezone === "string" ? s.timezone : "America/Guatemala",
      hours,
      slot_step_min: int(s.slot_step_min, 30, 5, 240),
      capacity: int(s.capacity, 1, 1, 50),
      min_notice_hours: int(s.min_notice_hours, 2, 0, 720),
      max_days_ahead: int(s.max_days_ahead, 30, 1, 365),
      reminder_hours: Array.isArray(s.reminder_hours)
        ? [...new Set((s.reminder_hours as unknown[]).map((h) => Math.round(Number(h))).filter((h) => h > 0 && h <= 168))]
        : [24, 2],
      updated_at: new Date().toISOString(),
    };
    const { error } = await db.from("booking_settings").upsert(row, { onConflict: "account_id" });
    if (error) {
      if (error.code === "23505") return NextResponse.json({ error: "Ese link ya lo usa otra empresa" }, { status: 409 });
      throw error;
    }

    for (const [i, t] of (b.types ?? []).entries()) {
      if (t._delete && t.id) {
        await db.from("appointment_types").delete().eq("id", t.id).eq("account_id", ctx.accountId);
        continue;
      }
      if (!t.name?.trim()) continue;
      const v = {
        account_id: ctx.accountId,
        name: t.name.trim().slice(0, 80),
        duration_min: int(t.duration_min, 30, 5, 600),
        color: /^#[0-9a-f]{6}$/i.test(t.color ?? "") ? t.color : "#6366f1",
        description: t.description?.slice(0, 300) || null,
        active: t.active !== false,
        position: i,
      };
      if (t.id) await db.from("appointment_types").update(v).eq("id", t.id).eq("account_id", ctx.accountId);
      else await db.from("appointment_types").insert(v);
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
