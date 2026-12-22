// GET  /api/orders?conversation_id=… — órdenes del CRM de esa conversación
// POST /api/orders — crea la orden en el CRM y devuelve el resumen para el chat.
import { NextResponse } from "next/server";
import { getCurrentAccount, requireRole, toErrorResponse } from "@/lib/auth/account";
import { getInventory } from "@/lib/zauru/client";
import { applySalesRule } from "@/lib/sales/rules";
import { orderSummary, PAYMENT_METHODS, SHIPPING_METHODS } from "@/lib/orders/summary";

export const dynamic = "force-dynamic";

const COLS =
  "id, order_number, items, subtotal, shipping_method, shipping_cost, total, payment_method, delivery_date, note, status, created_at";

export async function GET(request: Request) {
  try {
    const ctx = await getCurrentAccount();
    const conversationId = new URL(request.url).searchParams.get("conversation_id");
    let query = ctx.supabase
      .from("crm_orders")
      .select(COLS)
      .eq("account_id", ctx.accountId)
      .order("created_at", { ascending: false })
      .limit(30);
    if (conversationId) query = query.eq("conversation_id", conversationId);
    const { data, error } = await query;
    if (error) throw error;
    return NextResponse.json({ orders: data ?? [] });
  } catch (err) {
    return toErrorResponse(err);
  }
}

interface Body {
  conversation_id?: string;
  lines?: { item_id?: unknown; quantity?: unknown; name?: unknown; unit_price?: unknown }[];
  shipping_method?: string;
  shipping_cost?: unknown;
  payment_method?: string;
  delivery_date?: string | null;
  note?: string | null;
}

export async function POST(request: Request) {
  let ctx;
  try {
    ctx = await requireRole("agent");
  } catch (err) {
    return toErrorResponse(err);
  }
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  if (!body.conversation_id) {
    return NextResponse.json({ error: "Falta la conversación" }, { status: 400 });
  }
  if (!SHIPPING_METHODS.includes(body.shipping_method as never)) {
    return NextResponse.json({ error: "Elige el tipo de envío" }, { status: 400 });
  }
  if (!PAYMENT_METHODS.includes(body.payment_method as never)) {
    return NextResponse.json({ error: "Elige el método de pago" }, { status: 400 });
  }
  const shippingCost =
    body.shipping_method === "Recoger en tienda" ? 0 : Math.max(0, Number(body.shipping_cost) || 0);
  const deliveryDate =
    body.delivery_date && /^\d{4}-\d{2}-\d{2}$/.test(body.delivery_date) ? body.delivery_date : null;

  // Precios y nombres oficiales desde Zauru cuando el producto existe allí.
  let byId = new Map<number, { name: string; price: number; code: string | null }>();
  try {
    const inv = await getInventory(ctx.accountId);
    byId = new Map(inv.map((i) => [i.id, { name: i.name, price: i.price, code: i.code }]));
  } catch {
    /* si Zauru no responde, se usan los datos enviados */
  }

  const items = (body.lines ?? [])
    .map((l) => {
      const id = Number(l.item_id);
      const quantity = Math.floor(Number(l.quantity));
      const z = byId.get(id);
      return {
        item_id: id,
        code: z?.code ?? null,
        name: z?.name ?? String(l.name ?? "").slice(0, 200),
        unit_price: z?.price ?? (Number(l.unit_price) || 0),
        quantity,
      };
    })
    .filter((l) => l.quantity > 0 && l.name);
  if (!items.length) {
    return NextResponse.json({ error: "Agrega al menos un producto" }, { status: 400 });
  }

  const subtotal = items.reduce((s, i) => s + i.unit_price * i.quantity, 0);
  const total = subtotal + shippingCost;

  const { data: conv } = await ctx.supabase
    .from("conversations")
    .select("id")
    .eq("id", body.conversation_id)
    .eq("account_id", ctx.accountId)
    .maybeSingle();
  if (!conv) return NextResponse.json({ error: "Conversación no encontrada" }, { status: 404 });

  const { data, error } = await ctx.supabase
    .from("crm_orders")
    .insert({
      account_id: ctx.accountId,
      conversation_id: body.conversation_id,
      order_number: 0, // lo asigna el trigger
      items,
      subtotal,
      shipping_method: body.shipping_method,
      shipping_cost: shippingCost,
      total,
      payment_method: body.payment_method,
      delivery_date: deliveryDate,
      note: body.note?.slice(0, 500) || null,
      created_by: ctx.userId,
    })
    .select(COLS)
    .single();
  if (error || !data) {
    console.error("[orders] insert:", error);
    return NextResponse.json({ error: "No se pudo guardar la orden" }, { status: 500 });
  }

  try {
    await applySalesRule(ctx.supabase, {
      accountId: ctx.accountId,
      userId: ctx.userId,
      conversationId: body.conversation_id,
      event: "order_created",
      value: total,
    });
  } catch (e) {
    console.error("[orders] regla de embudo:", e);
  }

  const summary = orderSummary({
    order_number: data.order_number,
    items,
    subtotal,
    shipping_method: data.shipping_method,
    shipping_cost: shippingCost,
    total,
    payment_method: data.payment_method,
    delivery_date: deliveryDate,
    note: data.note,
  });

  return NextResponse.json({ order: data, summary }, { status: 201 });
}
