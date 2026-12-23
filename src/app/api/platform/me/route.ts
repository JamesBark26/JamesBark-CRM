// GET /api/platform/me — ¿es Super Admin? ¿está en el modo Super Admin (fuera de empresas)?
import { NextResponse } from "next/server";
import { getPlatformHome, platformStatus } from "@/lib/platform/admin";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await platformStatus();
  if (!s.isAdmin || !s.user) return NextResponse.json({ isPlatformAdmin: false, aal2: true, hasFactor: s.hasFactor });
  const homeId = await getPlatformHome(s.user.id);
  const { data: prof } = await createServiceClient().from("profiles").select("account_id").eq("user_id", s.user.id).maybeSingle();
  return NextResponse.json({
    isPlatformAdmin: true,
    aal2: true,
    hasFactor: s.hasFactor,
    homeAccountId: homeId,
    inHome: prof?.account_id === homeId,
  });
}
