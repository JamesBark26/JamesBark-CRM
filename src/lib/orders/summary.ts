// Formato del mensaje de WhatsApp para productos y órdenes del CRM.

export const SHIPPING_METHODS = [
  "Recoger en tienda",
  "Envío a domicilio",
  "Envío por paquetería",
] as const;

export const PAYMENT_METHODS = [
  "Efectivo",
  "Tarjeta",
  "Transferencia / depósito",
  "Contra entrega",
] as const;

export const q = (n: number) =>
  `Q${Number(n).toLocaleString("es-GT", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export function productCaption(name: string, price: number) {
  return `${name}\n\n*Precio:* ${q(price)}`;
}

export interface SummaryLine {
  name: string;
  unit_price: number;
  quantity: number;
}

function fmtDate(iso: string | null | undefined) {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  return dt.toLocaleDateString("es-GT", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function orderSummary(o: {
  order_number: number;
  items: SummaryLine[];
  subtotal: number;
  shipping_method: string;
  shipping_cost: number;
  total: number;
  payment_method: string;
  delivery_date?: string | null;
  note?: string | null;
}) {
  const lines: string[] = [];
  lines.push(`🛍️ *Resumen de tu pedido #${o.order_number}*`, "");
  lines.push("🛒 *Artículos:*", "");
  for (const it of o.items) {
    lines.push(
      `👉 ${it.name}`,
      `Precio: ${q(it.unit_price)}`,
      `Cantidad: ${it.quantity}`,
      `Total: ${q(it.unit_price * it.quantity)}`,
      "",
    );
  }
  lines.push(`🧾 *Subtotal:* ${q(o.subtotal)}`, "");
  lines.push(`🛵 *Envío* ${o.shipping_method}: ${q(o.shipping_cost)}`, "");
  lines.push(`💰 *Total:* ${q(o.total)}`, "");
  lines.push(`💳 *Método de pago:* ${o.payment_method}`);
  const d = fmtDate(o.delivery_date);
  if (d) lines.push("", `📅 *Fecha de entrega:* ${d}`);
  if (o.note) lines.push("", `📝 *Nota:* ${o.note}`);
  return lines.join("\n");
}
