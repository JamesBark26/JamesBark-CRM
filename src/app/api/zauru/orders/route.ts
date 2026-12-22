// GET  /api/zauru/orders?conversation_id=… — órdenes creadas en esa conversación
// POST /api/zauru/orders — crea una orden de venta en Zauru (Consumidor final,
//      Tienda Zona 15) y la guarda ligada a la conversación.
import { NextResponse } from "next/server";
import { requireRole, getCurrentAccount, toErrorResponse } from "@/lib/auth/account";
import {
  createSalesOrder,
  getInventory,
  ZauruEntityError,
  type OrderLine,
} from "@/lib/zauru/client";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const ctx = await getCurrentAccount();
    const conversationId = new URL(request.url).searchParams.get("conversation_id");
    let query = ctx.supabase
      .from("zauru_orders")
      .select("id, order_number, zauru_id, total, items, created_at")
      .eq("account_id", ctx.accountId)
      .order("created_at", { ascending: false })
      .limit(20);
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
  lines?: { item_id?: unknown; quantity?: unknown }[];
  note?: string;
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

  const lines: OrderLine[] = (body.lines ?? [])
    .map((l) => ({ item_id: Number(l.item_id), quantity: Number(l.quantity) }))
    .filter((l) => Number.isInteger(l.item_id) && l.item_id > 0 && l.quantity > 0);
  if (!lines.length) {
    return NextResponse.json({ error: "Agrega al menos un producto" }, { status: 400 });
  }

  try {
    // Precios y nombres oficiales desde Zauru (no se confía en el navegador).
    const inventory = await getInventory(ctx.accountId);
    const byId = new Map(inventory.map((i) => [i.id, i]));
    const detail = lines.map((l) => {
      const it = byId.get(l.item_id);
      return {
        item_id: l.item_id,
        quantity: l.quantity,
        name: it?.name ?? `Producto ${l.item_id}`,
        code: it?.code ?? null,
        unit_price: it?.price ?? null,
      };
    });

    let contactName = "";
    if (body.conversation_id) {
      const { data } = await ctx.supabase
        .from("conversations")
        .select("contact:contacts(name, phone)")
        .eq("id", body.conversation_id)
        .eq("account_id", ctx.accountId)
        .maybeSingle();
      const c = (data as unknown as { contact?: { name?: string; phone?: string } } | null)?.contact;
      contactName = [c?.name, c?.phone].filter(Boolean).join(" · ");
    }

    const reference = `CRM${contactName ? ` - ${contactName}` : ""}`.slice(0, 120);
    const r = await createSalesOrder(ctx.accountId, {
      lines,
      reference,
      memo: body.note?.slice(0, 500) || "Cotización / orden creada desde el CRM",
    });

    if (!r.ok) {
      console.error("[zauru/orders] error al crear:", r.status, JSON.stringify(r.data).slice(0, 800));
      return NextResponse.json(
        { error: `Zauru rechazó la orden (HTTP ${r.status})`, detail: r.data },
        { status: 502 },
      );
    }

    const order = r.data as { id?: number; order_number?: string | number; total?: string | number };
    const total =
      Number(order.total) ||
      detail.reduce((s, d) => s + (d.unit_price ?? 0) * d.quantity, 0);

    const { data: saved, error } = await ctx.supabase
      .from("zauru_orders")
      .insert({
        account_id: ctx.accountId,
        conversation_id: body.conversation_id ?? null,
        zauru_id: order.id ?? null,
        order_number: order.order_number != null ? String(order.order_number) : null,
        total,
        items: detail,
        memo: body.note ?? null,
        created_by: ctx.userId,
      })
      .select("id, order_number, zauru_id, total, items, created_at")
      .single();
    if (error) console.error("[zauru/orders] no se guardó en el CRM:", error);

    return NextResponse.json({ order: saved ?? { ...order, total, items: detail } }, { status: 201 });
  } catch (err) {
    const status = err instanceof ZauruEntityError ? 409 : 502;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error con Zauru" },
      { status },
    );
  }
}
