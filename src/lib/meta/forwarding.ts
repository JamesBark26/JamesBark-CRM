// Webhooks multiempresa.
//
// HUB (el CRM que tiene configurada la URL de webhook de la app de Meta):
//   - guarda en `webhook_forwards` qué página / cuenta IG / WABA pertenece
//     a otro CRM, y le reenvía el cuerpo crudo con la misma firma de Meta.
// CLIENTE (cualquier otro CRM con la misma app de Meta):
//   - al conectar su página o WhatsApp se registra en el hub con
//     META_FORWARD_HUB_URL + META_FORWARD_HUB_SECRET.
import { createServiceClient } from "@/lib/supabase/service";

export type ForwardChannel = "messenger" | "instagram" | "whatsapp";

const FORWARDED_HEADER = "x-crm-forwarded";

export function isForwardedRequest(req: Request) {
  return req.headers.get(FORWARDED_HEADER) === "1";
}

function ownOrigin() {
  try {
    return new URL(process.env.NEXT_PUBLIC_APP_URL ?? "").origin;
  } catch {
    return null;
  }
}

/** Busca destinos para ids que este CRM no reconoce y reenvía el webhook. */
export async function forwardUnknown(ids: string[], rawBody: string, signature: string | null) {
  if (!ids.length) return;
  const db = createServiceClient();
  const { data } = await db.from("webhook_forwards").select("object_id, target_url").in("object_id", ids);
  const own = ownOrigin();
  const targets = [...new Set((data ?? []).map((r) => r.target_url as string))].filter((u) => {
    try {
      return new URL(u).origin !== own;
    } catch {
      return false;
    }
  });
  await Promise.all(
    targets.map(async (url) => {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(signature ? { "X-Hub-Signature-256": signature } : {}),
            [FORWARDED_HEADER]: "1",
          },
          body: rawBody,
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) console.warn("[forward] destino respondió", res.status, url);
      } catch (e) {
        console.warn("[forward] no se pudo reenviar a", url, e instanceof Error ? e.message : e);
      }
    }),
  );
}

/** CRM cliente: registra sus ids en el hub (si está configurado). */
export async function registerWithHub(
  items: { id: string | null | undefined; channel: ForwardChannel }[],
  label?: string | null,
) {
  const hub = process.env.META_FORWARD_HUB_URL;
  const secret = process.env.META_FORWARD_HUB_SECRET;
  const app = process.env.NEXT_PUBLIC_APP_URL;
  if (!hub || !secret || !app) return;
  const base = app.replace(/\/$/, "");
  const entries = items
    .filter((i): i is { id: string; channel: ForwardChannel } => !!i.id)
    .map((i) => ({
      object_id: i.id,
      channel: i.channel,
      target_url: i.channel === "whatsapp" ? `${base}/api/whatsapp/webhook` : `${base}/api/meta/webhook`,
    }));
  if (!entries.length) return;
  try {
    const res = await fetch(hub, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-hub-secret": secret },
      body: JSON.stringify({ entries, label: label ?? null }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.warn("[forward] el hub rechazó el registro", res.status);
  } catch (e) {
    console.warn("[forward] no se pudo registrar en el hub", e instanceof Error ? e.message : e);
  }
}
