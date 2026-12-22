// GET /api/platform/me — ¿es Super Admin? ¿tiene verificación en dos pasos activa?
import { NextResponse } from "next/server";
import { platformStatus } from "@/lib/platform/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await platformStatus();
  return NextResponse.json({ isPlatformAdmin: s.isAdmin, aal2: s.aal2, hasFactor: s.hasFactor });
}
