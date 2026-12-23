// GET /api/platform/analytics?from&to — comparativo de empresas (Super Admin).
import { NextResponse } from "next/server";
import { platformErrorResponse, requirePlatformAdmin } from "@/lib/platform/admin";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { db } = await requirePlatformAdmin();
    const u = new URL(request.url);
    const to = u.searchParams.get("to") ? new Date(u.searchParams.get("to")!) : new Date();
    const from = u.searchParams.get("from") ? new Date(u.searchParams.get("from")!) : new Date(to.getTime() - 30 * 86_400_000);
    const { data, error } = await db.rpc("platform_analytics", { p_from: from.toISOString(), p_to: to.toISOString() });
    if (error) throw error;
    return NextResponse.json({ companies: data ?? [] });
  } catch (err) {
    return platformErrorResponse(err);
  }
}
