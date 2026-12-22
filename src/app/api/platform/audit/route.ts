// GET /api/platform/audit — últimos 100 movimientos del Super Admin.
import { NextResponse } from "next/server";
import { platformErrorResponse, requirePlatformAdmin } from "@/lib/platform/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { db } = await requirePlatformAdmin();
    const { data } = await db
      .from("platform_audit_log")
      .select("id, action, account_id, details, created_at, account:accounts(name)")
      .order("created_at", { ascending: false })
      .limit(100);
    return NextResponse.json({ entries: data ?? [] });
  } catch (err) {
    return platformErrorResponse(err);
  }
}
