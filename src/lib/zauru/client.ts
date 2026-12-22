// Cliente para la API de Zauru (https://app.zauru.com), por marca (cuenta).
// Cada cuenta guarda sus credenciales en `zauru_settings` (token cifrado).
// Compatibilidad: la cuenta ZAURU_DEFAULT_ACCOUNT_ID puede seguir usando
// las variables de entorno ZAURU_* si no tiene fila propia.
import { createServiceClient } from "@/lib/supabase/service";
import { decrypt } from "@/lib/whatsapp/encryption";

const BASE = "https://app.zauru.com";

export interface ZauruCreds {
  accountId: string;
  email: string;
  token: string;
  entityId: string | null;
  agencyId: string | null;
  payeeId: string | null;
  entityName: string | null;
}

export class ZauruNotConfiguredError extends Error {
  constructor() {
    super("Zauru no está configurado para esta marca. Configúralo en Configuración → Zauru.");
  }
}

const credsCache = new Map<string, { at: number; creds: ZauruCreds | null }>();

export function clearZauruCache(accountId: string) {
  credsCache.delete(accountId);
  templateCache.delete(accountId);
  itemsCache.delete(accountId);
  payeeCache.delete(accountId);
}

export async function getZauruCreds(accountId: string): Promise<ZauruCreds | null> {
  const hit = credsCache.get(accountId);
  if (hit && Date.now() - hit.at < 60_000) return hit.creds;
  let creds: ZauruCreds | null = null;
  const { data } = await createServiceClient()
    .from("zauru_settings")
    .select("enabled, user_email, user_token, entity_id, agency_id, payee_id, entity_name")
    .eq("account_id", accountId)
    .maybeSingle();
  if (data) {
    if (data.enabled && data.user_email && data.user_token) {
      creds = {
        accountId,
        email: data.user_email,
        token: decrypt(data.user_token),
        entityId: data.entity_id ?? null,
        agencyId: data.agency_id ?? null,
        payeeId: data.payee_id ?? null,
        entityName: data.entity_name ?? null,
      };
    }
  } else if (
    process.env.ZAURU_DEFAULT_ACCOUNT_ID === accountId &&
    process.env.ZAURU_USER_EMAIL &&
    process.env.ZAURU_USER_TOKEN
  ) {
    creds = {
      accountId,
      email: process.env.ZAURU_USER_EMAIL,
      token: process.env.ZAURU_USER_TOKEN,
      entityId: process.env.ZAURU_ENTITY_ID ?? null,
      agencyId: process.env.ZAURU_AGENCY_ID ?? null,
      payeeId: process.env.ZAURU_PAYEE_ID ?? null,
      entityName: null,
    };
  }
  credsCache.set(accountId, { at: Date.now(), creds });
  return creds;
}

async function requireCreds(accountId: string) {
  const c = await getZauruCreds(accountId);
  if (!c) throw new ZauruNotConfiguredError();
  return c;
}

export interface ZauruResult {
  path: string;
  status: number;
  ok: boolean;
  data: unknown;
}

export async function zauruFetch(
  creds: Pick<ZauruCreds, "email" | "token">,
  path: string,
  init: RequestInit = {},
): Promise<ZauruResult> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      "Content-type": "application/json",
      "X-User-Email": creds.email,
      "X-User-Token": creds.token,
      ...(init.headers ?? {}),
    },
    cache: "no-store",
    redirect: "manual",
  });
  const text = await res.text();
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    data = text.slice(0, 500);
  }
  return { path, status: res.status, ok: res.ok, data };
}

// ------------------------------------------------------------------
// Candado de entidad: Zauru usa la entidad activa del usuario. Si no es
// la configurada (BRANDROOM), no se lee inventario ni se crean órdenes.
// ------------------------------------------------------------------
export class ZauruEntityError extends Error {
  constructor(public actual: unknown, public expected: string, name?: string | null) {
    super(
      `Zauru está en otra empresa (entidad ${String(actual)}). Cámbiala a ${name || `la entidad ${expected}`} en Zauru y vuelve a intentar.`,
    );
  }
}

interface OrderTemplate {
  entity_id?: number;
  agency_id?: number;
  seller_id?: number;
  payment_term_id?: number;
}

const templateCache = new Map<string, { at: number; tpl: OrderTemplate }>();

export async function ensureEntity(accountId: string, force = false): Promise<OrderTemplate> {
  const creds = await requireCreds(accountId);
  const hit = templateCache.get(accountId);
  if (!force && hit && Date.now() - hit.at < 30_000) return hit.tpl;
  const r = await zauruFetch(creds, "/sales/orders/new.json");
  if (!r.ok || !r.data || typeof r.data !== "object") {
    throw new Error(`No se pudo consultar Zauru (HTTP ${r.status})`);
  }
  const tpl = r.data as OrderTemplate;
  if (creds.entityId && String(tpl.entity_id) !== String(creds.entityId)) {
    templateCache.delete(accountId);
    throw new ZauruEntityError(tpl.entity_id, creds.entityId, creds.entityName);
  }
  templateCache.set(accountId, { at: Date.now(), tpl });
  return tpl;
}

// ------------------------------------------------------------------
// Inventario (productos con precio, stock y foto)
// ------------------------------------------------------------------
export interface ZauruItem {
  id: number;
  name: string;
  code: string | null;
  category: string;
  price: number;
  stock: number;
  photo: string | null;
  photoLarge: string | null;
  description: string | null;
}

interface RawPhoto {
  url?: string | null;
  square_400?: { url?: string | null };
  thumbnail_fill?: { url?: string | null };
}
interface RawItem {
  name?: string;
  code?: string | null;
  description?: string | null;
  price?: string | number | null;
  stock?: number | string | null;
  photo?: RawPhoto | null;
}

const itemsCache = new Map<string, { at: number; items: ZauruItem[] }>();

function parseItems(data: unknown): ZauruItem[] {
  const out: ZauruItem[] = [];
  if (!data || typeof data !== "object") return out;
  for (const [category, group] of Object.entries(data as Record<string, unknown>)) {
    if (!group || typeof group !== "object") continue;
    for (const [id, raw] of Object.entries(group as Record<string, RawItem>)) {
      if (!raw || typeof raw !== "object") continue;
      out.push({
        id: Number(id),
        name: raw.name ?? "",
        code: raw.code ?? null,
        category: category || "Sin categoría",
        price: Number(raw.price ?? 0) || 0,
        stock: Number(raw.stock ?? 0) || 0,
        photo: raw.photo?.square_400?.url ?? raw.photo?.url ?? null,
        photoLarge: raw.photo?.url ?? null,
        description: raw.description ?? null,
      });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export async function getInventory(accountId: string, force = false): Promise<ZauruItem[]> {
  const hit = itemsCache.get(accountId);
  if (!force && hit && Date.now() - hit.at < 60_000) return hit.items;
  const creds = await requireCreds(accountId);
  await ensureEntity(accountId);
  const agency = creds.agencyId;
  const base = "/ecommerce/ecommerce_requests/get_items_for_ecommerce.json";
  let r = await zauruFetch(creds, agency ? `${base}?force_agency=${agency}` : base);
  if (!r.ok && agency) r = await zauruFetch(creds, base);
  if (!r.ok) throw new Error(`Zauru no devolvió el inventario (HTTP ${r.status})`);
  const items = parseItems(r.data);
  itemsCache.set(accountId, { at: Date.now(), items });
  return items;
}

// ------------------------------------------------------------------
// Cliente "Consumidor final"
// ------------------------------------------------------------------
const payeeCache = new Map<string, number>();

export async function getConsumidorFinalId(accountId: string): Promise<number> {
  const creds = await requireCreds(accountId);
  if (creds.payeeId) return Number(creds.payeeId);
  const cached = payeeCache.get(accountId);
  if (cached) return cached;
  const r = await zauruFetch(creds, "/sales/clients.json");
  if (!r.ok || !Array.isArray(r.data)) {
    throw new Error(`No se pudo leer la lista de clientes (HTTP ${r.status})`);
  }
  const list = r.data as { id: number; name?: string; tin?: string }[];
  const norm = (s?: string) =>
    (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const found =
    list.find((c) => norm(c.name) === "consumidor final") ??
    list.find((c) => norm(c.name).includes("consumidor final")) ??
    list.find((c) => norm(c.tin).replace(/[^a-z]/g, "") === "cf");
  if (!found) {
    throw new Error('No encontré el cliente "Consumidor final" en Zauru');
  }
  payeeCache.set(accountId, found.id);
  return found.id;
}

// ------------------------------------------------------------------
// Crear orden de venta
// ------------------------------------------------------------------
export interface OrderLine {
  item_id: number;
  quantity: number;
  unit_price?: number;
}

export async function createSalesOrder(accountId: string, input: {
  lines: OrderLine[];
  reference: string;
  memo?: string;
}) {
  const creds = await requireCreds(accountId);
  const tpl = await ensureEntity(accountId, true);
  const payeeId = await getConsumidorFinalId(accountId);
  const agencyId = Number(creds.agencyId || tpl.agency_id);

  const details: Record<string, Record<string, string>> = {};
  input.lines.forEach((l, i) => {
    details[String(i)] = {
      item_id: String(l.item_id),
      quantity: String(l.quantity),
      ...(l.unit_price != null ? { unit_price: String(l.unit_price) } : {}),
    };
  });

  const payload = {
    reference: input.reference,
    memo: input.memo ?? "Creada desde el CRM",
    agency_id: String(agencyId),
    payee_id: String(payeeId),
    ...(tpl.seller_id ? { seller_id: String(tpl.seller_id) } : {}),
    ...(tpl.payment_term_id ? { payment_term_id: String(tpl.payment_term_id) } : {}),
    taxable: "1",
    invoice_details_attributes: details,
  };

  // Zauru (Rails) envuelve los parámetros bajo la clave del modelo.
  let r = await zauruFetch(creds, "/sales/orders.json", {
    method: "POST",
    body: JSON.stringify({ invoice: payload }),
  });
  if (r.status === 400) {
    r = await zauruFetch(creds, "/sales/orders.json", {
      method: "POST",
      body: JSON.stringify({ order: payload }),
    });
  }
  return r;
}
