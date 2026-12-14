"use client";

// Panel derecho del chat: inventario de Zauru (con foto) y
// creación de cotización / orden de venta (Consumidor final, Tienda Zona 15).

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Minus, Package, Plus, RefreshCw, Search, Send, ShoppingCart, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { PAYMENT_METHODS, productCaption, SHIPPING_METHODS } from "@/lib/orders/summary";

export type ZauruTab = "inventory" | "order";

interface Item {
  id: number;
  name: string;
  code: string | null;
  category: string;
  price: number;
  stock: number;
  photo: string | null;
  photoLarge: string | null;
}

interface CartLine {
  item: Item;
  quantity: number;
}

interface SavedOrder {
  id: string;
  order_number: number;
  total: number | null;
  payment_method: string;
  created_at: string;
}

const money = (n: number) =>
  `Q${n.toLocaleString("es-GT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function ZauruPanel({
  open,
  onOpenChange,
  tab,
  onTabChange,
  conversationId,
  onSendText,
  onSendImage,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  tab: ZauruTab;
  onTabChange: (t: ZauruTab) => void;
  conversationId: string;
  /** Envía texto al chat del cliente. */
  onSendText: (text: string) => void;
  /** Envía una imagen con texto al chat del cliente. */
  onSendImage: (url: string, caption: string) => void;
}) {
  const [q, setQ] = useState("");
  const [onlyStock, setOnlyStock] = useState(true);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [note, setNote] = useState("");
  const [shipping, setShipping] = useState<string>(SHIPPING_METHODS[0]);
  const [shippingCost, setShippingCost] = useState("");
  const [payment, setPayment] = useState<string>(PAYMENT_METHODS[0]);
  const [deliveryDate, setDeliveryDate] = useState("");
  const [creating, setCreating] = useState(false);
  const [orders, setOrders] = useState<SavedOrder[]>([]);

  // El carrito es por conversación.
  useEffect(() => {
    setCart([]);
    setNote("");
    setShippingCost("");
    setDeliveryDate("");
  }, [conversationId]);

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const p = new URLSearchParams({ q, stock: onlyStock ? "1" : "0" });
        if (refresh) p.set("refresh", "1");
        const res = await fetch(`/api/zauru/items?${p}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Error");
        setItems(json.items ?? []);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error");
        setItems([]);
      } finally {
        setLoading(false);
      }
    },
    [q, onlyStock],
  );

  const loadOrders = useCallback(async () => {
    try {
      const res = await fetch(`/api/orders?conversation_id=${conversationId}`);
      const json = await res.json();
      if (res.ok) setOrders(json.orders ?? []);
    } catch {
      /* noop */
    }
  }, [conversationId]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => void load(), 300);
    return () => clearTimeout(t);
  }, [open, load]);

  useEffect(() => {
    if (open && tab === "order") void loadOrders();
  }, [open, tab, loadOrders]);

  const add = (item: Item) => {
    setCart((c) => {
      const ex = c.find((l) => l.item.id === item.id);
      if (ex) return c.map((l) => (l.item.id === item.id ? { ...l, quantity: l.quantity + 1 } : l));
      return [...c, { item, quantity: 1 }];
    });
    toast.success("Agregado a la orden");
  };

  const sendProduct = (item: Item) => {
    const caption = productCaption(item.name, item.price);
    const url = item.photoLarge ?? item.photo;
    if (url) onSendImage(url, caption);
    else onSendText(caption);
    toast.success("Producto enviado al chat");
    void fetch("/api/sales/event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversation_id: conversationId, event: "product_sent" }),
    }).catch(() => {});
  };

  const setQty = (id: number, qty: number) =>
    setCart((c) =>
      qty <= 0 ? c.filter((l) => l.item.id !== id) : c.map((l) => (l.item.id === id ? { ...l, quantity: qty } : l)),
    );

  const subtotal = useMemo(() => cart.reduce((s, l) => s + l.item.price * l.quantity, 0), [cart]);
  const shipCost = shipping === SHIPPING_METHODS[0] ? 0 : Math.max(0, Number(shippingCost) || 0);
  const total = subtotal + shipCost;
  const count = cart.reduce((s, l) => s + l.quantity, 0);

  const createOrder = async () => {
    if (!cart.length || creating) return;
    setCreating(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversation_id: conversationId,
          shipping_method: shipping,
          shipping_cost: shipCost,
          payment_method: payment,
          delivery_date: deliveryDate || null,
          note: note || null,
          lines: cart.map((l) => ({
            item_id: l.item.id,
            quantity: l.quantity,
            name: l.item.name,
            unit_price: l.item.price,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Error al crear la orden");
      onSendText(json.summary);
      toast.success(`Orden #${json.order?.order_number} creada y enviada al chat`);
      setCart([]);
      setNote("");
      setShippingCost("");
      setDeliveryDate("");
      void loadOrders();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    } finally {
      setCreating(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b p-4 pb-3">
          <SheetTitle>Inventario y órdenes</SheetTitle>
          <div className="mt-2 flex gap-1 rounded-lg bg-muted p-1">
            {(
              [
                ["inventory", "Inventario", Package],
                ["order", `Crear orden${count ? ` (${count})` : ""}`, ShoppingCart],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => onTabChange(key)}
                className={cn(
                  "flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium",
                  tab === key ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
        </SheetHeader>

        {tab === "inventory" ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="space-y-2 border-b p-3">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Buscar producto, código o categoría…"
                  className="pl-8"
                />
              </div>
              <div className="flex items-center justify-between text-xs">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={onlyStock} onChange={(e) => setOnlyStock(e.target.checked)} />
                  Solo con existencia
                </label>
                <button
                  type="button"
                  onClick={() => void load(true)}
                  className="flex items-center gap-1 text-muted-foreground hover:text-foreground"
                >
                  <RefreshCw className={cn("h-3 w-3", loading && "animate-spin")} /> Actualizar
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {loading && !items.length ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : error ? (
                <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>
              ) : !items.length ? (
                <p className="py-10 text-center text-sm text-muted-foreground">Sin resultados</p>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  {items.map((it) => (
                    <div key={it.id} className="flex flex-col overflow-hidden rounded-lg border bg-card">
                      <div className="aspect-square bg-white">
                        {it.photo ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={it.photo} alt={it.name} loading="lazy" className="h-full w-full object-contain" />
                        ) : (
                          <div className="flex h-full items-center justify-center text-muted-foreground">
                            <Package className="h-8 w-8" />
                          </div>
                        )}
                      </div>
                      <div className="flex flex-1 flex-col gap-1 p-2">
                        <p className="line-clamp-3 text-[11px] font-medium leading-tight" title={it.name}>
                          {it.name}
                        </p>
                        {it.code && <p className="text-[10px] text-muted-foreground">{it.code}</p>}
                        <div className="mt-auto flex items-center justify-between pt-1">
                          <span className="text-sm font-semibold">{money(it.price)}</span>
                          <span
                            className={cn(
                              "rounded px-1.5 py-0.5 text-[10px] font-medium",
                              it.stock > 0 ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700",
                            )}
                          >
                            {it.stock > 0 ? `${it.stock} disp.` : "Agotado"}
                          </span>
                        </div>
                        <div className="mt-1 grid grid-cols-2 gap-1">
                          <Button size="sm" className="h-7 px-1 text-[11px]" onClick={() => sendProduct(it)}>
                            <Send className="mr-1 h-3 w-3" /> Enviar
                          </Button>
                          <Button size="sm" variant="secondary" className="h-7 px-1 text-[11px]" onClick={() => add(it)}>
                            <Plus className="mr-1 h-3 w-3" /> Orden
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
              {!cart.length ? (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  <p>La orden está vacía.</p>
                  <Button variant="link" size="sm" onClick={() => onTabChange("inventory")}>
                    Ir al inventario
                  </Button>
                </div>
              ) : (
                cart.map((l) => (
                  <div key={l.item.id} className="flex gap-2 rounded-lg border p-2">
                    <div className="h-14 w-14 shrink-0 overflow-hidden rounded bg-white">
                      {l.item.photo && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={l.item.photo} alt="" className="h-full w-full object-contain" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-xs font-medium">{l.item.name}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {money(l.item.price)} c/u{l.quantity > l.item.stock ? " · ⚠️ más que la existencia" : ""}
                      </p>
                      <div className="mt-1 flex items-center gap-1">
                        <button type="button" className="rounded border p-0.5" onClick={() => setQty(l.item.id, l.quantity - 1)}>
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-6 text-center text-xs">{l.quantity}</span>
                        <button type="button" className="rounded border p-0.5" onClick={() => setQty(l.item.id, l.quantity + 1)}>
                          <Plus className="h-3 w-3" />
                        </button>
                        <span className="ml-auto text-xs font-semibold">{money(l.item.price * l.quantity)}</span>
                        <button type="button" className="ml-1 text-muted-foreground hover:text-destructive" onClick={() => setQty(l.item.id, 0)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}

              {orders.length > 0 && (
                <div className="pt-4">
                  <p className="mb-1 text-xs font-semibold text-muted-foreground">Órdenes de esta conversación</p>
                  {orders.map((o) => (
                    <div key={o.id} className="flex justify-between border-b py-1.5 text-xs">
                      <span>Pedido #{o.order_number} · {o.payment_method}</span>
                      <span>
                        {o.total != null ? money(Number(o.total)) : ""} ·{" "}
                        {new Date(o.created_at).toLocaleDateString("es-GT")}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2 border-t p-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-muted-foreground">Envío</span>
                  <select
                    value={shipping}
                    onChange={(e) => setShipping(e.target.value)}
                    className="h-8 w-full rounded-md border bg-background px-2"
                  >
                    {SHIPPING_METHODS.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Costo de envío (Q)</span>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    disabled={shipping === SHIPPING_METHODS[0]}
                    value={shipping === SHIPPING_METHODS[0] ? "0" : shippingCost}
                    onChange={(e) => setShippingCost(e.target.value)}
                    className="h-8"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Método de pago</span>
                  <select
                    value={payment}
                    onChange={(e) => setPayment(e.target.value)}
                    className="h-8 w-full rounded-md border bg-background px-2"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Fecha de entrega</span>
                  <Input type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} className="h-8" />
                </label>
              </div>
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota (opcional)" className="h-8" />
              <div className="space-y-0.5 pt-1">
                <div className="flex justify-between"><span>Subtotal</span><span>{money(subtotal)}</span></div>
                <div className="flex justify-between"><span>Envío</span><span>{money(shipCost)}</span></div>
                <div className="flex justify-between text-base font-bold"><span>Total</span><span>{money(total)}</span></div>
              </div>
              <Button className="w-full" disabled={!cart.length || creating} onClick={() => void createOrder()}>
                {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShoppingCart className="mr-2 h-4 w-4" />}
                Crear orden y enviar al chat
              </Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
