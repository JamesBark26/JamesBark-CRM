// GET /api/platform/errors — últimos errores del servidor (Super Admin).
import { NextResponse } from "next/server";
import { platformErrorResponse, requirePlatformAdmin } from "@/lib/platform/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { db } = await requirePlatformAdmin();
    const { data, error } = await db
      .from("platform_error_log")
      .select("id, created_at, source, message")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw error;
    return NextResponse.json({ errors: data ?? [] });
  } catch (err) {
    return platformErrorResponse(err);
  }
}
