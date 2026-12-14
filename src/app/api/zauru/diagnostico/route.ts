// GET /api/zauru/diagnostico — sólo admin. Prueba la conexión con Zauru:
// entidad activa, bodegas/agencias y algunos productos. No expone credenciales.
import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { getZauruEnv, zauruFetch, type ZauruResult } from "@/lib/zauru/client";

export const dynamic = "force-dynamic";

function summarize(r: ZauruResult, max = 15) {
  let sample: unknown = r.data;
  if (Array.isArray(r.data)) sample = r.data.slice(0, max);
  else if (r.data && typeof r.data === "object") {
    const entries = Object.entries(r.data as Record<string, unknown>).slice(0, max);
    sample = Object.fromEntries(entries);
  }
  return { path: r.path, status: r.status, ok: r.ok, sample };
}

export async function GET() {
  try {
    await requireRole("admin");
    const { entityId } = getZauruEnv();
    const out: Record<string, unknown> = { entityId };

    // Intentos de cambiar a la entidad configurada (se reporta el resultado).
    if (entityId) {
      const attempts = [
        `/apps/change_entity.json?entity_id=${entityId}`,
        `/entities/${entityId}/change.json`,
        `/settings/entities/${entityId}/change_entity.json`,
      ];
      out.cambioEntidad = [];
      for (const p of attempts) {
        try {
          const r = await zauruFetch(p);
          (out.cambioEntidad as unknown[]).push({ path: p, status: r.status });
        } catch (e) {
          (out.cambioEntidad as unknown[]).push({ path: p, error: String(e) });
        }
      }
    }

    const agencias = await zauruFetch("/settings/agencies.json");
    out.agencias = Array.isArray(agencias.data)
      ? {
          status: agencias.status,
          lista: (agencias.data as Record<string, unknown>[]).map((a) => ({
            id: a.id,
            name: a.name,
            entity_id: a.entity_id,
          })),
        }
      : summarize(agencias);

    out.productos = summarize(
      await zauruFetch("/ecommerce/ecommerce_requests/get_items_for_ecommerce.json"),
      3,
    );
    out.plantillaOrden = summarize(await zauruFetch("/sales/orders/new.json"), 40);

    return NextResponse.json(out);
  } catch (err) {
    if (err instanceof Error && err.message === "Zauru no está configurado") {
      return NextResponse.json({ error: err.message }, { status: 500 });
    }
    return toErrorResponse(err);
  }
}
