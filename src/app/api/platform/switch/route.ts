// POST /api/platform/switch { account_id } — el Super Admin entra a otra empresa.
import { NextResponse } from "next/server";
import { platformErrorResponse, requirePlatformAdmin, switchToAccount } from "@/lib/platform/admin";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { userId } = await requirePlatformAdmin();
    const b = (await request.json().catch(() => ({}))) as { account_id?: string };
    if (!b.account_id) return NextResponse.json({ error: "Falta la empresa" }, { status: 400 });
    await switchToAccount(userId, b.account_id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return platformErrorResponse(err);
  }
}
