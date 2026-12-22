// GET /api/zauru/diagnostico — sólo admin. Prueba la conexión con Zauru de
// la marca actual: entidad activa, bodegas y algunos productos.
import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { getZauruCreds, zauruFetch, type ZauruResult } from "@/lib/zauru/client";

export const dynamic = "force-dynamic";

function summarize(r: ZauruResult, max = 15) {
  let sample: unknown = r.data;
  if (Array.isArray(r.data)) sample = r.data.slice(0, max);
  else if (r.data && typeof r.data === "object") {
    sample = Object.fromEntries(Object.entries(r.data as Record<string, unknown>).slice(0, max));
  }
  return { path: r.path, status: r.status, ok: r.ok, sample };
}

export async function GET() {
  try {
    const ctx = await requireRole("admin");
    const creds = await getZauruCreds(ctx.accountId);
    if (!creds) return NextResponse.json({ error: "Zauru no está configurado para esta marca" }, { status: 404 });

    const tpl = await zauruFetch(creds, "/sales/orders/new.json");
    const agencias = await zauruFetch(creds, "/settings/agencies.json");
    const productos = await zauruFetch(creds, "/ecommerce/ecommerce_requests/get_items_for_ecommerce.json");
    const t = (tpl.data ?? {}) as { entity_id?: number; agency_id?: number };
    return NextResponse.json({
      entidadConfigurada: creds.entityId,
      entidadActiva: t.entity_id ?? null,
      entidadCorrecta: !creds.entityId || String(t.entity_id) === String(creds.entityId),
      bodegaConfigurada: creds.agencyId,
      agencias: Array.isArray(agencias.data)
        ? {
            status: agencias.status,
            lista: (agencias.data as Record<string, unknown>[]).map((a) => ({ id: a.id, name: a.name, entity_id: a.entity_id })),
          }
        : summarize(agencias),
      productos: { status: productos.status, ok: productos.ok },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
