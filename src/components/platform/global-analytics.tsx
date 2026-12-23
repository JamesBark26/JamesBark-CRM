"use client";

// Analíticas de todas las empresas juntas (modo Super Admin).

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { cn } from "@/lib/utils";

interface Company {
  account_id: string;
  name: string;
  new_conversations: number;
  inbound: number;
  outbound: number;
  orders: number;
  sales_total: number;
  appointments: number;
}

const RANGES = [
  { key: "7", label: "7 días" },
  { key: "30", label: "30 días" },
  { key: "90", label: "90 días" },
  { key: "month", label: "Este mes" },
] as const;

const q = (n: number) => `Q${Number(n || 0).toLocaleString("es-GT", { maximumFractionDigits: 0 })}`;

type SortKey = "name" | "inbound" | "outbound" | "new_conversations" | "orders" | "sales_total" | "appointments";

export function GlobalAnalytics({ showBack = true }: { showBack?: boolean }) {
  const [range, setRange] = useState<(typeof RANGES)[number]["key"]>("30");
  const [rows, setRows] = useState<Company[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("inbound");
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const el = document.documentElement;
    setDark(el.dataset.mode === "dark" || el.classList.contains("dark"));
  }, []);

  useEffect(() => {
    const to = new Date();
    const from =
      range === "month" ? new Date(to.getFullYear(), to.getMonth(), 1) : new Date(to.getTime() - Number(range) * 86_400_000);
    setRows(null);
    setError(null);
    void fetch(`/api/platform/analytics?from=${from.toISOString()}&to=${to.toISOString()}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? "Sin acceso");
        setRows(j.companies ?? []);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Error"));
  }, [range]);

  const sorted = useMemo(
    () =>
      [...(rows ?? [])].sort((a, b) =>
        sort === "name" ? a.name.localeCompare(b.name) : Number(b[sort]) - Number(a[sort]),
      ),
    [rows, sort],
  );
  const total = useMemo(
    () =>
      (rows ?? []).reduce(
        (t, c) => ({
          inbound: t.inbound + c.inbound,
          outbound: t.outbound + c.outbound,
          chats: t.chats + c.new_conversations,
          orders: t.orders + c.orders,
          sales: t.sales + Number(c.sales_total),
          appts: t.appts + c.appointments,
        }),
        { inbound: 0, outbound: 0, chats: 0, orders: 0, sales: 0, appts: 0 },
      ),
    [rows],
  );
  const color = dark ? "#338ced" : "#257de0";

  const Th = ({ k, children, right }: { k: SortKey; children: ReactNode; right?: boolean }) => (
    <th className={cn("py-2 pr-3 font-medium", right && "text-right")}>
      <button type="button" onClick={() => setSort(k)} className={cn("hover:text-foreground", sort === k && "text-foreground underline")}>
        {children}
      </button>
    </th>
  );

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 lg:p-6">
      <div className="flex flex-wrap items-center gap-2">
        {showBack && (
          <Link href="/admin" className="mr-1 rounded-md p-1 text-muted-foreground hover:bg-muted" aria-label="Volver">
            <ArrowLeft className="h-5 w-5" />
          </Link>
        )}
        <h1 className="mr-2 text-xl font-bold">Analíticas de todas las empresas</h1>
        <div className="flex rounded-lg bg-muted p-0.5 text-xs font-medium">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => setRange(r.key)}
              className={cn("rounded-md px-3 py-1", range === r.key ? "bg-background shadow-sm" : "text-muted-foreground")}
            >
              {r.label}
            </button>
          ))}
        </div>
        {!rows && !error && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>

      {error && <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}

      {rows && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {[
              ["Empresas", String(rows.length)],
              ["Chats nuevos", String(total.chats)],
              ["Mensajes recibidos", String(total.inbound)],
              ["Mensajes enviados", String(total.outbound)],
              ["Ventas", `${q(total.sales)}`],
              ["Citas", String(total.appts)],
            ].map(([l, v]) => (
              <div key={l} className="rounded-xl border bg-card p-4">
                <p className="text-xs text-muted-foreground">{l}</p>
                <p className="mt-1 text-2xl font-bold tabular-nums">{v}</p>
              </div>
            ))}
          </div>

          <section className="rounded-xl border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold">Mensajes recibidos por empresa</h2>
            <div style={{ height: Math.max(160, sorted.length * 36) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={[...(rows ?? [])].sort((a, b) => b.inbound - a.inbound)} layout="vertical" margin={{ top: 0, right: 32, left: 8, bottom: 0 }} barCategoryGap={8}>
                  <XAxis type="number" hide allowDecimals={false} />
                  <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 12, fill: "currentColor" }} tickLine={false} axisLine={false} />
                  <Tooltip
                    cursor={{ fill: "currentColor", fillOpacity: 0.05 }}
                    contentStyle={{ borderRadius: 8, fontSize: 12 }}
                    formatter={(v) => [String(v), "Mensajes recibidos"]}
                  />
                  <Bar dataKey="inbound" fill={color} radius={[0, 4, 4, 0]} label={{ position: "right", fontSize: 12, fill: "currentColor" }} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="rounded-xl border bg-card p-4">
            <h2 className="mb-1 text-sm font-semibold">Detalle por empresa</h2>
            <p className="mb-2 text-xs text-muted-foreground">Toca un encabezado para ordenar.</p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <Th k="name">Empresa</Th>
                    <Th k="new_conversations" right>Chats nuevos</Th>
                    <Th k="inbound" right>Recibidos</Th>
                    <Th k="outbound" right>Enviados</Th>
                    <Th k="orders" right>Órdenes</Th>
                    <Th k="sales_total" right>Vendido</Th>
                    <Th k="appointments" right>Citas</Th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((c) => (
                    <tr key={c.account_id} className="border-t">
                      <td className="py-2 pr-3 font-medium">{c.name}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{c.new_conversations}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{c.inbound}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{c.outbound}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{c.orders}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{q(c.sales_total)}</td>
                      <td className="py-2 text-right tabular-nums">{c.appointments}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
