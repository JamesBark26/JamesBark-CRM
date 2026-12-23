// POST /api/platform/home — el Super Admin sale de las empresas y vuelve a su espacio.
import { NextResponse } from "next/server";
import { getPlatformHome, platformErrorResponse, requirePlatformAdmin, switchToAccount } from "@/lib/platform/admin";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const { userId } = await requirePlatformAdmin();
    await switchToAccount(userId, await getPlatformHome(userId));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return platformErrorResponse(err);
  }
}
