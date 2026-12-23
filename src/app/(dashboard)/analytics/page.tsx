"use client";

// Analíticas de la empresa: resumen, mensajes por día, horas pico, canales,
// asesores y embudo. Sólo administradores.

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useAuth } from "@/hooks/use-auth";
import { GlobalAnalytics } from "@/components/platform/global-analytics";
import { cn } from "@/lib/utils";

interface Data {
  summary: {
    new_conversations: number;
    inbound: number;
    outbound: number;
    avg_first_response_min: number | null;
    median_first_response_min: number | null;
    unanswered_now: number;
    orders: number;
    sales_total: number;
    appointments: number;
    appointments_done: number;
    appointments_no_show: number;
    appointments_cancelled: number;
  };
  daily: { day: string; inbound: number; outbound: number; whatsapp: number; messenger: number; instagram: number }[];
  heatmap: { dow: number; hour: number; count: number }[];
  channels: Record<string, number>;
  agents: {
    user_id: string;
    name: string;
    chats: number;
    avg_first_response_min: number | null;
    orders: number;
    sales_total: number;
    appointments: number;
  }[];
  csat?: { responses: number; avg: number | null; dist: Record<string, number> } | null;
  funnel: {
    pipeline: string | null;
    stages: { name: string; color: string; count: number; value: number }[];
    stale: number;
    won: number;
    lost: number;
  };
}

// Paleta validada (slots 1-3) — claro / oscuro.
const SERIES = {
  light: ["#257de0", "#f47230", "#00b894"],
  dark: ["#338ced", "#e76624", "#00a888"],
};
const CHANNELS: { key: "whatsapp" | "messenger" | "instagram"; label: string }[] = [
  { key: "whatsapp", label: "WhatsApp" },
  { key: "messenger", label: "Facebook" },
  { key: "instagram", label: "Instagram" },
];
const DOW = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

const RANGES = [
  { key: "today", label: "Hoy" },
  { key: "7d", label: "7 días" },
  { key: "30d", label: "30 días" },
  { key: "month", label: "Este mes" },
  { key: "custom", label: "Rango" },
] as const;

const q = (n: number) => `Q${Number(n || 0).toLocaleString("es-GT", { maximumFractionDigits: 0 })}`;
const fmtMin = (m: number | null | undefined) => {
  if (m == null) return "—";
  if (m < 1) return "< 1 min";
  if (m < 60) return `${Math.round(m)} min`;
  const h = m / 60;
  return h < 24 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} días`;
};

function useDark() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const el = document.documentElement;
    const read = () => setDark(el.dataset.mode === "dark" || el.classList.contains("dark"));
    read();
    const mo = new MutationObserver(read);
    mo.observe(el, { attributes: true, attributeFilter: ["data-mode", "class"] });
    return () => mo.disconnect();
  }, []);
  return dark;
}

function rangeDates(key: string, from: string, to: string) {
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (key === "today") return { from: start, to: now };
  if (key === "7d") return { from: new Date(start.getTime() - 6 * 86_400_000), to: now };
  if (key === "month") return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: now };
  if (key === "custom" && from && to) {
    const f = new Date(`${from}T00:00:00`);
    const t = new Date(`${to}T00:00:00`);
    t.setDate(t.getDate() + 1);
    return { from: f, to: t };
  }
  return { from: new Date(start.getTime() - 29 * 86_400_000), to: now };
}

function Tile({ label, value, hint, alert }: { label: string; value: string; hint?: string; alert?: boolean }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-2xl font-bold tabular-nums", alert && "text-red-600")}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Panel({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-xl border bg-card p-4", className)}>
      <h2 className="mb-3 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { name: string; value: number; color: string }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-medium">{label}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: p.color }} />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="ml-auto font-semibold tabular-nums">{p.value}</span>
        </p>
      ))}
    </div>
  );
}

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="mb-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

function CompanyAnalytics() {
  const { canEditSettings, loading: authLoading } = useAuth();
  const dark = useDark();
  const colors = dark ? SERIES.dark : SERIES.light;

  const [range, setRange] = useState<(typeof RANGES)[number]["key"]>("30d");
  const [cFrom, setCFrom] = useState("");
  const [cTo, setCTo] = useState("");
  const [channel, setChannel] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { from, to } = rangeDates(range, cFrom, cTo);
    setLoading(true);
    setError(null);
    try {
      const p = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
      if (channel) p.set("channel", channel);
      const r = await fetch(`/api/analytics?${p}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "No se pudo cargar");
      setData(j);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }, [range, cFrom, cTo, channel]);

  useEffect(() => {
    if (range === "custom" && (!cFrom || !cTo)) return;
    void load();
  }, [load, range, cFrom, cTo]);

  const daily = useMemo(
    () =>
      (data?.daily ?? []).map((d) => ({
        ...d,
        label: new Date(`${d.day}T12:00:00`).toLocaleDateString("es-GT", { day: "numeric", month: "short" }),
      })),
    [data],
  );

  const heat = useMemo(() => {
    const grid = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
    for (const h of data?.heatmap ?? []) grid[h.dow][h.hour] = h.count;
    const max = Math.max(1, ...grid.flat());
    return { grid, max };
  }, [data]);

  const channelBars = useMemo(
    () => CHANNELS.map((c, i) => ({ name: c.label, value: data?.channels?.[c.key] ?? 0, fill: colors[i] })),
    [data, colors],
  );

  if (!authLoading && !canEditSettings) {
    return <p className="p-6 text-sm text-muted-foreground">Analíticas está disponible para administradores.</p>;
  }

  const s = data?.summary;
  const funnelMax = Math.max(1, ...(data?.funnel.stages ?? []).map((x) => x.count));

  return (
    <div className="mx-auto w-full max-w-7xl space-y-4 p-4 lg:p-6">
      {/* Filtros: una sola fila */}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-2 text-xl font-bold">Analíticas</h1>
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
        {range === "custom" && (
          <div className="flex items-center gap-1 text-xs">
            <input type="date" value={cFrom} onChange={(e) => setCFrom(e.target.value)} className="h-8 rounded-md border bg-background px-2" />
            a
            <input type="date" value={cTo} onChange={(e) => setCTo(e.target.value)} className="h-8 rounded-md border bg-background px-2" />
          </div>
        )}
        <select value={channel} onChange={(e) => setChannel(e.target.value)} className="h-8 rounded-md border bg-background px-2 text-xs">
          <option value="">Todos los canales</option>
          {CHANNELS.map((c) => (
            <option key={c.key} value={c.key}>{c.label}</option>
          ))}
        </select>
        {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>

      {error && <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}

      {!data ? (
        !error && (
          <div className="flex justify-center py-20">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        )
      ) : (
        <>
          {/* Resumen */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
            <Tile label="Chats nuevos" value={String(s!.new_conversations)} />
            <Tile label="Mensajes recibidos" value={String(s!.inbound)} hint={`${s!.outbound} enviados`} />
            <Tile
              label="Primera respuesta"
              value={fmtMin(s!.median_first_response_min)}
              hint={`mediana · promedio ${fmtMin(s!.avg_first_response_min)}`}
            />
            <Tile label="Sin responder ahora" value={String(s!.unanswered_now)} alert={s!.unanswered_now > 0} />
            <Tile label="Ventas" value={q(s!.sales_total)} hint={`${s!.orders} órdenes`} />
            <Tile
              label="Citas"
              value={String(s!.appointments)}
              hint={`${s!.appointments_done} realizadas · ${s!.appointments_no_show} no asistió`}
            />
            <Tile
              label="Satisfacción"
              value={data.csat?.avg != null ? `${Number(data.csat.avg).toFixed(1)} / 5` : "—"}
              hint={data.csat?.responses ? `${data.csat.responses} encuesta${data.csat.responses === 1 ? "" : "s"}` : "Actívala en Atención al cliente"}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            {/* Mensajes por día */}
            <Panel title="Mensajes por día" className="lg:col-span-2">
              {daily.length ? (
                <>
                  <Legend items={[{ label: "Recibidos", color: colors[0] }, { label: "Enviados", color: colors[1] }]} />
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={daily} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                        <CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.08} />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: "currentColor", opacity: 0.6 }} tickLine={false} axisLine={false} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "currentColor", opacity: 0.6 }} tickLine={false} axisLine={false} />
                        <Tooltip content={<ChartTooltip />} cursor={{ stroke: "currentColor", strokeOpacity: 0.2 }} />
                        <Line type="monotone" dataKey="inbound" name="Recibidos" stroke={colors[0]} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                        <Line type="monotone" dataKey="outbound" name="Enviados" stroke={colors[1]} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </>
              ) : (
                <p className="py-10 text-center text-sm text-muted-foreground">Sin mensajes en este periodo.</p>
              )}
            </Panel>

            {/* Chats por canal */}
            <Panel title="Chats nuevos por canal">
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={channelBars} layout="vertical" margin={{ top: 0, right: 24, left: 8, bottom: 0 }} barCategoryGap={12}>
                    <XAxis type="number" allowDecimals={false} hide />
                    <YAxis type="category" dataKey="name" width={80} tick={{ fontSize: 12, fill: "currentColor" }} tickLine={false} axisLine={false} />
                    <Tooltip content={<ChartTooltip />} cursor={{ fill: "currentColor", fillOpacity: 0.05 }} />
                    <Bar
                      dataKey="value"
                      name="Chats"
                      radius={[0, 4, 4, 0]}
                      label={{ position: "right", fontSize: 12, fill: "currentColor" }}
                      shape={(props: unknown) => {
                        const p = props as { x: number; y: number; width: number; height: number; payload: { fill: string } };
                        const w = Math.max(0, p.width);
                        const r = Math.min(4, w / 2, p.height / 2);
                        return (
                          <path
                            d={`M${p.x},${p.y} h${w - r} a${r},${r} 0 0 1 ${r},${r} v${p.height - 2 * r} a${r},${r} 0 0 1 -${r},${r} h-${w - r} z`}
                            fill={p.payload.fill}
                          />
                        );
                      }}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            {/* Horas pico */}
            <Panel title="¿Cuándo escriben los clientes? (mensajes recibidos)" className="lg:col-span-2">
              <div className="overflow-x-auto">
                <table className="w-full border-separate" style={{ borderSpacing: 2 }}>
                  <thead>
                    <tr>
                      <th />
                      {Array.from({ length: 24 }, (_, h) => (
                        <th key={h} className="text-[9px] font-normal text-muted-foreground">
                          {h % 3 === 0 ? h : ""}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                      <tr key={d}>
                        <td className="pr-1 text-[10px] text-muted-foreground">{DOW[d]}</td>
                        {heat.grid[d].map((n, h) => (
                          <td
                            key={h}
                            title={`${DOW[d]} ${h}:00 — ${n} mensaje${n === 1 ? "" : "s"}`}
                            className="h-5 min-w-4 rounded-sm"
                            style={{
                              background: n ? colors[0] : "currentColor",
                              opacity: n ? 0.15 + 0.85 * (n / heat.max) : 0.05,
                            }}
                          />
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">Más oscuro = más mensajes. Pasa el cursor para ver el número.</p>
            </Panel>

            {/* Embudo */}
            <Panel title={`Embudo${data.funnel.pipeline ? ` · ${data.funnel.pipeline}` : ""}`}>
              {data.funnel.stages.length ? (
                <div className="space-y-2">
                  {data.funnel.stages.map((st) => (
                    <div key={st.name} title={`${st.count} leads · ${q(st.value)}`}>
                      <div className="flex justify-between text-xs">
                        <span className="font-medium">{st.name}</span>
                        <span className="tabular-nums text-muted-foreground">
                          {st.count} · {q(st.value)}
                        </span>
                      </div>
                      <div className="mt-1 h-2 rounded bg-muted">
                        <div className="h-2 rounded" style={{ width: `${(st.count / funnelMax) * 100}%`, background: colors[0] }} />
                      </div>
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-3 pt-2 text-xs text-muted-foreground">
                    <span>Ganados: <b className="text-foreground">{data.funnel.won}</b></span>
                    <span>Perdidos: <b className="text-foreground">{data.funnel.lost}</b></span>
                    {data.funnel.stale > 0 && (
                      <span className="flex items-center gap-1 text-red-600">
                        <AlertTriangle className="h-3 w-3" /> {data.funnel.stale} estancados
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Crea un embudo en Pipelines para ver esta sección.</p>
              )}
            </Panel>
          </div>

          {/* Asesores */}
          <Panel title="Asesores">
            {data.agents.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Asesor</th>
                      <th className="py-2 pr-3 text-right font-medium">Chats atendidos</th>
                      <th className="py-2 pr-3 text-right font-medium">Primera respuesta</th>
                      <th className="py-2 pr-3 text-right font-medium">Órdenes</th>
                      <th className="py-2 pr-3 text-right font-medium">Vendido</th>
                      <th className="py-2 text-right font-medium">Citas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.agents.map((a) => (
                      <tr key={a.user_id} className="border-t">
                        <td className="py-2 pr-3 font-medium">{a.name}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{a.chats}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{fmtMin(a.avg_first_response_min)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{a.orders}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{q(a.sales_total)}</td>
                        <td className="py-2 text-right tabular-nums">{a.appointments}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Aún no hay asesores en esta empresa.</p>
            )}
          </Panel>

          {/* Tabla por día (vista de datos) */}
          {daily.length > 0 && (
            <details className="rounded-xl border bg-card p-4 text-sm">
              <summary className="cursor-pointer font-semibold">Ver datos por día</summary>
              <table className="mt-3 w-full text-left text-xs">
                <thead className="text-muted-foreground">
                  <tr>
                    <th className="py-1">Día</th>
                    <th className="py-1 text-right">Recibidos</th>
                    <th className="py-1 text-right">Enviados</th>
                    <th className="py-1 text-right">WhatsApp</th>
                    <th className="py-1 text-right">Facebook</th>
                    <th className="py-1 text-right">Instagram</th>
                  </tr>
                </thead>
                <tbody>
                  {daily.map((d) => (
                    <tr key={d.day} className="border-t">
                      <td className="py-1">{d.label}</td>
                      <td className="py-1 text-right tabular-nums">{d.inbound}</td>
                      <td className="py-1 text-right tabular-nums">{d.outbound}</td>
                      <td className="py-1 text-right tabular-nums">{d.whatsapp}</td>
                      <td className="py-1 text-right tabular-nums">{d.messenger}</td>
                      <td className="py-1 text-right tabular-nums">{d.instagram}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
        </>
      )}
    </div>
  );
}

// En modo Super Admin (fuera de las empresas) se ven todas las empresas juntas.
export default function AnalyticsPage() {
  const [mode, setMode] = useState<"loading" | "global" | "company">("loading");
  useEffect(() => {
    void fetch("/api/platform/me")
      .then((r) => r.json())
      .then((j) => setMode(j.isPlatformAdmin && j.inHome ? "global" : "company"))
      .catch(() => setMode("company"));
  }, []);
  if (mode === "loading") {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  return mode === "global" ? <GlobalAnalytics showBack={false} /> : <CompanyAnalytics />;
}
