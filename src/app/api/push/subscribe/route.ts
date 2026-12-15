// POST   /api/push/subscribe { endpoint, keys: { p256dh, auth } } — guarda el dispositivo
// DELETE /api/push/subscribe { endpoint } — lo quita
import { NextResponse } from "next/server";
import { getCurrentAccount, toErrorResponse } from "@/lib/auth/account";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const ctx = await getCurrentAccount();
    const b = (await request.json()) as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    if (!b.endpoint?.startsWith("https://") || !b.keys?.p256dh || !b.keys?.auth) {
      return NextResponse.json({ error: "Suscripción inválida" }, { status: 400 });
    }
    const db = createServiceClient();
    const { error } = await db.from("push_subscriptions").upsert(
      {
        endpoint: b.endpoint,
        p256dh: b.keys.p256dh,
        auth: b.keys.auth,
        user_id: ctx.userId,
        account_id: ctx.accountId,
        user_agent: request.headers.get("user-agent")?.slice(0, 300) ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "endpoint" },
    );
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await getCurrentAccount();
    const b = (await request.json().catch(() => ({}))) as { endpoint?: string };
    if (b.endpoint) {
      await createServiceClient().from("push_subscriptions").delete().eq("endpoint", b.endpoint).eq("user_id", ctx.userId);
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
