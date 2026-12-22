// PATCH /api/platform/accounts/:id { status: "active" | "paused" }
import { NextResponse } from "next/server";
import { audit, platformErrorResponse, requirePlatformAdmin } from "@/lib/platform/admin";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { userId, db } = await requirePlatformAdmin();
    const b = (await request.json().catch(() => ({}))) as { status?: string };
    if (b.status !== "active" && b.status !== "paused") {
      return NextResponse.json({ error: "Estado inválido" }, { status: 400 });
    }
    const { error } = await db.from("accounts").update({ status: b.status }).eq("id", id);
    if (error) throw error;
    await audit(userId, b.status === "paused" ? "pause_account" : "resume_account", id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return platformErrorResponse(err);
  }
}
