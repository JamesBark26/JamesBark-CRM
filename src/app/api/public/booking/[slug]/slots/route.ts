// GET /api/public/booking/:slug/slots?type_id=…&day=YYYY-MM-DD
import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { slotsFor } from "@/lib/appointments/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const u = new URL(request.url);
  const typeId = u.searchParams.get("type_id") ?? "";
  const day = u.searchParams.get("day") ?? "";
  if (!typeId || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  }
  const db = createServiceClient();
  const { data: cfg } = await db
    .from("booking_settings")
    .select("account_id, public_enabled")
    .eq("slug", slug.toLowerCase())
    .maybeSingle();
  if (!cfg?.public_enabled) return NextResponse.json({ error: "No disponible" }, { status: 404 });
  const { slots } = await slotsFor(db, cfg.account_id, typeId, day);
  return NextResponse.json({ slots });
}
