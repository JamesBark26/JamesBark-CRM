"use client";

// Panel del Super Admin: empresas (marcas), crear, entrar, pausar y bitácora.

import { useCallback, useEffect, useState } from "react";
import { Building2, Loader2, LogIn, Pause, Play, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";

interface Row {
  id: string;
  name: string;
  logo_url: string | null;
  status: "active" | "paused";
  created_at: string;
  members: number;
  owner_email: string | null;
  whatsapp: boolean;
  messenger: boolean;
  instagram: boolean;
  zauru: boolean;
  page_name: string | null;
  active_chats_30d: number;
}
interface CompanyStat {
  account_id: string;
  name: string;
  logo_url: string | null;
  new_conversations: number;
  inbound: number;
  outbound: number;
  orders: number;
  sales_total: number;
  appointments: number;
}
interface UserRow {
  email: string;
  name: string | null;
  role: string;
  company: string | null;
  super_admin: boolean;
}
const ROLES: Record<string, string> = { owner: "Dueño", admin: "Admin", agent: "Asesor", viewer: "Solo lectura" };
interface AuditEntry {
  id: number;
  action: string;
  created_at: string;
  account?: { name?: string } | null;
}

const ACTIONS: Record<string, string> = {
  switch_account: "Entró a la empresa",
  create_account: "Creó la empresa",
  pause_account: "Pausó la empresa",
  resume_account: "Reactivó la empresa",
};

function Pill({ on, label }: { on: boolean; label: string }) {
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-[10px] font-semibold",
        on ? "bg-green-500/15 text-green-700 dark:text-green-400" : "bg-muted text-muted-foreground",
      )}
    >
      {label}
    </span>
  );
}

function Panel() {
  const { account } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [stats, setStats] = useState<CompanyStat[]>([]);
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("GTQ");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      fetch("/api/platform/accounts"),
      fetch("/api/platform/audit"),
      fetch("/api/platform/users"),
    ]);
    void fetch("/api/platform/analytics")
      .then((r) => r.json())
      .then((j) => setStats(j.companies ?? []))
      .catch(() => {});
    const ja = await a.json().catch(() => ({}));
    const jb = await b.json().catch(() => ({}));
    const jc = await c.json().catch(() => ({}));
    setUsers(jc.users ?? []);
    if (!a.ok) toast.error(ja.error ?? "No se pudo cargar");
    setRows(ja.accounts ?? []);
    setAudit(jb.entries ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const enter = async (id: string) => {
    setBusy(id);
    const r = await fetch("/api/platform/switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ account_id: id }),
    });
    if (r.ok) window.location.href = "/inbox";
    else {
      setBusy(null);
      toast.error((await r.json().catch(() => ({}))).error ?? "No se pudo entrar");
    }
  };

  const create = async () => {
    if (!name.trim()) return;
    setBusy("new");
    const r = await fetch("/api/platform/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, currency }),
    });
    if (r.ok) {
      toast.success("Empresa creada. Te llevo a su configuración.");
      window.location.href = "/settings?tab=brand";
    } else {
      setBusy(null);
      toast.error((await r.json().catch(() => ({}))).error ?? "No se pudo crear");
    }
  };

  const toggle = async (row: Row) => {
    const status = row.status === "active" ? "paused" : "active";
    if (status === "paused" && !confirm(`¿Pausar ${row.name}? Sus asesores no podrán entrar al CRM.`)) return;
    const r = await fetch(`/api/platform/accounts/${row.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (r.ok) {
      toast.success(status === "paused" ? "Empresa pausada" : "Empresa reactivada");
      void load();
    } else toast.error("No se pudo actualizar");
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 lg:p-6">
      <HomeCard />
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold">
          <Building2 className="h-5 w-5" /> Empresas
        </h1>
        <p className="text-sm text-muted-foreground">
          Estás en: <b>{account?.name}</b>. Desde aquí creas empresas, entras a cada una y las pausas.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-2 rounded-xl border p-4">
        <label className="flex-1 space-y-1 text-sm">
          <span className="font-medium">Nueva empresa</span>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre de la marca" />
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium">Moneda</span>
          <select value={currency} onChange={(e) => setCurrency(e.target.value)} className="h-9 rounded-md border bg-background px-2">
            <option value="GTQ">GTQ</option>
            <option value="USD">USD</option>
          </select>
        </label>
        <Button onClick={() => void create()} disabled={!name.trim() || busy === "new"}>
          {busy === "new" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
          Crear y configurar
        </Button>
      </div>

      {rows === null ? (
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => (
            <div
              key={r.id}
              className={cn("space-y-3 rounded-xl border bg-card p-4", r.id === account?.id && "border-primary", r.status === "paused" && "opacity-60")}
            >
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={r.logo_url || "/logo.png"} alt="" className="h-10 w-10 rounded-lg border bg-white object-contain p-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{r.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{r.owner_email ?? "Sin administrador aún"}</p>
                </div>
                {r.status === "paused" && <span className="text-xs font-semibold text-amber-600">Pausada</span>}
                {r.id === account?.id && <span className="text-xs font-semibold text-primary">Actual</span>}
              </div>
              <div className="flex flex-wrap gap-1">
                <Pill on={r.whatsapp} label="WhatsApp" />
                <Pill on={r.messenger} label="Messenger" />
                <Pill on={r.instagram} label="Instagram" />
                <Pill on={r.zauru} label="Zauru" />
              </div>
              <p className="text-xs text-muted-foreground">
                {r.members} usuario{r.members === 1 ? "" : "s"} · {r.active_chats_30d} chats activos (30 días)
              </p>
              <div className="flex gap-2">
                <Button size="sm" className="flex-1" onClick={() => void enter(r.id)} disabled={busy === r.id}>
                  {busy === r.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <LogIn className="mr-1 h-4 w-4" />}
                  Entrar
                </Button>
                <Button size="sm" variant="outline" onClick={() => void toggle(r)} title={r.status === "active" ? "Pausar" : "Reactivar"}>
                  {r.status === "active" ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-xl border p-4">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-sm font-semibold">Comparativo de empresas · últimos 30 días</p>
          <a href="/admin/analytics" className="text-xs font-medium text-primary hover:underline">Ver analíticas completas →</a>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 pr-2 font-medium">Empresa</th>
                <th className="py-1 pr-2 font-medium">Mensajes recibidos</th>
                <th className="py-1 pr-2 text-right font-medium">Enviados</th>
                <th className="py-1 pr-2 text-right font-medium">Chats nuevos</th>
                <th className="py-1 pr-2 text-right font-medium">Órdenes</th>
                <th className="py-1 pr-2 text-right font-medium">Vendido</th>
                <th className="py-1 text-right font-medium">Citas</th>
              </tr>
            </thead>
            <tbody>
              {stats.map((c) => {
                const max = Math.max(1, ...stats.map((x) => x.inbound));
                return (
                  <tr key={c.account_id} className="border-t">
                    <td className="py-1.5 pr-2 font-medium">{c.name}</td>
                    <td className="py-1.5 pr-2">
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-28 rounded bg-muted">
                          <div className="h-2 rounded bg-[#257de0] dark:bg-[#338ced]" style={{ width: `${(c.inbound / max) * 100}%` }} />
                        </div>
                        <span className="tabular-nums">{c.inbound}</span>
                      </div>
                    </td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{c.outbound}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{c.new_conversations}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{c.orders}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">Q{Number(c.sales_total).toLocaleString("es-GT")}</td>
                    <td className="py-1.5 text-right tabular-nums">{c.appointments}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl border p-4">
        <p className="mb-2 text-sm font-semibold">Usuarios ({users.length})</p>
        <div className="max-h-80 overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 pr-2 font-medium">Correo</th>
                <th className="py-1 pr-2 font-medium">Nombre</th>
                <th className="py-1 pr-2 font-medium">Empresa</th>
                <th className="py-1 font-medium">Rol</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.email} className="border-t">
                  <td className="py-1.5 pr-2">{u.email}</td>
                  <td className="py-1.5 pr-2">{u.name ?? "—"}</td>
                  <td className="py-1.5 pr-2">
                    {u.super_admin ? (
                      <span className="font-semibold text-primary">Super Admin</span>
                    ) : (
                      u.company ?? <span className="text-muted-foreground">Sin empresa</span>
                    )}
                  </td>
                  <td className="py-1.5">{u.super_admin ? "—" : u.company ? ROLES[u.role] ?? u.role : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ErrorLog />

      <div className="rounded-xl border p-4">
        <p className="mb-2 text-sm font-semibold">Bitácora de actividad</p>
        {!audit.length ? (
          <p className="text-xs text-muted-foreground">Sin movimientos aún.</p>
        ) : (
          <ul className="max-h-64 space-y-1 overflow-y-auto text-xs">
            {audit.map((e) => (
              <li key={e.id} className="flex justify-between gap-2 border-b py-1">
                <span>
                  {ACTIONS[e.action] ?? e.action}: <b>{e.account?.name ?? "—"}</b>
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {new Date(e.created_at).toLocaleString("es-GT", { dateStyle: "short", timeStyle: "short" })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ErrorLog() {
  const [errors, setErrors] = useState<{ id: number; created_at: string; source: string; message: string }[] | null>(null);
  useEffect(() => {
    void fetch("/api/platform/errors")
      .then((r) => r.json())
      .then((j) => setErrors(j.errors ?? []))
      .catch(() => setErrors([]));
  }, []);
  const last24 = (errors ?? []).filter((e) => Date.parse(e.created_at) > Date.now() - 86_400_000).length;
  return (
    <div className="rounded-xl border p-4">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-sm font-semibold">Errores del sistema</p>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${last24 ? "bg-red-500/15 text-red-600" : "bg-emerald-500/15 text-emerald-600"}`}>
          {last24 ? `${last24} en las últimas 24 h` : "Todo bien en las últimas 24 h"}
        </span>
      </div>
      {!errors ? (
        <p className="text-xs text-muted-foreground">Cargando…</p>
      ) : !errors.length ? (
        <p className="text-xs text-muted-foreground">Sin errores registrados.</p>
      ) : (
        <ul className="max-h-64 space-y-1 overflow-y-auto text-xs">
          {errors.map((e) => (
            <li key={e.id} className="border-b py-1">
              <div className="flex justify-between gap-2">
                <b className="truncate">{e.source}</b>
                <span className="shrink-0 text-muted-foreground">
                  {new Date(e.created_at).toLocaleString("es-GT", { dateStyle: "short", timeStyle: "short" })}
                </span>
              </div>
              <p className="break-words text-muted-foreground">{e.message}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function HomeCard() {
  const [busy, setBusy] = useState(false);
  const [inHome, setInHome] = useState(false);
  useEffect(() => {
    void fetch("/api/platform/me")
      .then((r) => r.json())
      .then((j) => setInHome(!!j.inHome))
      .catch(() => {});
  }, []);
  const go = async () => {
    setBusy(true);
    const r = await fetch("/api/platform/home", { method: "POST" });
    if (r.ok) window.location.href = "/analytics";
    else setBusy(false);
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary/5 p-4">
      <div>
        <p className="font-semibold">★ Regresar a Super Admin</p>
        <p className="text-sm text-muted-foreground">
          {inHome
            ? "Ya estás en modo Super Admin. En Analíticas (menú lateral) ves todas las empresas juntas."
            : "Sal de la empresa actual y ve las analíticas de todas las empresas desde el menú lateral."}
        </p>
      </div>
      <button
        type="button"
        onClick={() => (inHome ? (window.location.href = "/analytics") : void go())}
        disabled={busy}
        className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
      >
        {busy ? "Cambiando…" : inHome ? "Ver analíticas" : "Regresar a Super Admin"}
      </button>
    </div>
  );
}

export default function AdminPage() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    void fetch("/api/platform/me")
      .then((r) => r.json())
      .then((j) => setAllowed(!!j.isPlatformAdmin))
      .catch(() => setAllowed(false));
  }, []);
  if (allowed === null) {
    return (
      <div className="flex flex-1 items-center justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!allowed) return <p className="p-6 text-sm text-muted-foreground">No tienes acceso a esta sección.</p>;
  return <Panel />;
}
