// POST /api/zauru/settings/test { user_email?, user_token? } — prueba la conexión
// (con los datos escritos o los guardados) y devuelve entidad activa y bodegas.
import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { getZauruCreds, zauruFetch } from "@/lib/zauru/client";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const ctx = await requireRole("admin");
    const b = (await request.json().catch(() => ({}))) as { user_email?: string; user_token?: string };
    const saved = await getZauruCreds(ctx.accountId);
    const email = b.user_email?.trim() || saved?.email;
    const token = b.user_token?.trim() || (saved && saved.email === email ? saved.token : undefined);
    if (!email || !token) return NextResponse.json({ error: "Escribe el correo y la API key" }, { status: 400 });
    const creds = { email, token };
    const tpl = await zauruFetch(creds, "/sales/orders/new.json");
    if (tpl.status === 401) return NextResponse.json({ error: "Correo o API key incorrectos" }, { status: 400 });
    if (!tpl.ok) {
      return NextResponse.json(
        { error: `Zauru respondió ${tpl.status}. Revisa que el usuario tenga permiso de Órdenes de venta.` },
        { status: 400 },
      );
    }
    const ag = await zauruFetch(creds, "/settings/agencies.json");
    const items = await zauruFetch(creds, "/ecommerce/ecommerce_requests/get_items_for_ecommerce.json");
    const t = tpl.data as { entity_id?: number };
    return NextResponse.json({
      entity_id: t.entity_id ?? null,
      agencies: Array.isArray(ag.data)
        ? (ag.data as { id: number; name: string }[]).map((a) => ({ id: a.id, name: a.name }))
        : [],
      agencies_status: ag.status,
      items_ok: items.ok,
      items_status: items.status,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
