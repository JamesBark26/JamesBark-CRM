// Cliente mínimo para la API de Zauru (https://app.zauru.com).
// Credenciales sólo desde variables de entorno del servidor.

const BASE = "https://app.zauru.com";

export function getZauruEnv() {
  const email = process.env.ZAURU_USER_EMAIL;
  const token = process.env.ZAURU_USER_TOKEN;
  const entityId = process.env.ZAURU_ENTITY_ID;
  if (!email || !token) throw new Error("Zauru no está configurado");
  return { email, token, entityId };
}

export interface ZauruResult {
  path: string;
  status: number;
  ok: boolean;
  data: unknown;
}

export async function zauruFetch(
  path: string,
  init: RequestInit = {},
): Promise<ZauruResult> {
  const { email, token } = getZauruEnv();
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      "Content-type": "application/json",
      "X-User-Email": email,
      "X-User-Token": token,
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
  constructor(public actual: unknown, public expected: string) {
    super(
      `Zauru está en otra empresa (entidad ${String(actual)}). Cámbiala a BRANDROOM en Zauru y vuelve a intentar.`,
    );
  }
}

interface OrderTemplate {
  entity_id?: number;
  agency_id?: number;
  seller_id?: number;
  payment_term_id?: number;
}

let entityCheckedAt = 0;
let cachedTemplate: OrderTemplate | null = null;

export async function ensureEntity(force = false): Promise<OrderTemplate> {
  const { entityId } = getZauruEnv();
  if (!force && cachedTemplate && Date.now() - entityCheckedAt < 30_000) {
    return cachedTemplate;
  }
  const r = await zauruFetch("/sales/orders/new.json");
  if (!r.ok || !r.data || typeof r.data !== "object") {
    throw new Error(`No se pudo consultar Zauru (HTTP ${r.status})`);
  }
  const tpl = r.data as OrderTemplate;
  if (entityId && String(tpl.entity_id) !== String(entityId)) {
    cachedTemplate = null;
    throw new ZauruEntityError(tpl.entity_id, entityId);
  }
  cachedTemplate = tpl;
  entityCheckedAt = Date.now();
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

let itemsCache: { at: number; items: ZauruItem[] } | null = null;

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

export async function getInventory(force = false): Promise<ZauruItem[]> {
  if (!force && itemsCache && Date.now() - itemsCache.at < 60_000) {
    return itemsCache.items;
  }
  await ensureEntity();
  const agency = process.env.ZAURU_AGENCY_ID;
  const base = "/ecommerce/ecommerce_requests/get_items_for_ecommerce.json";
  let r = await zauruFetch(agency ? `${base}?force_agency=${agency}` : base);
  if (!r.ok && agency) r = await zauruFetch(base);
  if (!r.ok) throw new Error(`Zauru no devolvió el inventario (HTTP ${r.status})`);
  const items = parseItems(r.data);
  itemsCache = { at: Date.now(), items };
  return items;
}

// ------------------------------------------------------------------
// Cliente "Consumidor final"
// ------------------------------------------------------------------
let payeeCache: number | null = null;

export async function getConsumidorFinalId(): Promise<number> {
  if (process.env.ZAURU_PAYEE_ID) return Number(process.env.ZAURU_PAYEE_ID);
  if (payeeCache) return payeeCache;
  const r = await zauruFetch("/sales/clients.json");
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
  payeeCache = found.id;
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

export async function createSalesOrder(input: {
  lines: OrderLine[];
  reference: string;
  memo?: string;
}) {
  const tpl = await ensureEntity(true);
  const payeeId = await getConsumidorFinalId();
  const agencyId = Number(process.env.ZAURU_AGENCY_ID || tpl.agency_id);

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
  let r = await zauruFetch("/sales/orders.json", {
    method: "POST",
    body: JSON.stringify({ invoice: payload }),
  });
  if (r.status === 400) {
    r = await zauruFetch("/sales/orders.json", {
      method: "POST",
      body: JSON.stringify({ order: payload }),
    });
  }
  return r;
}
