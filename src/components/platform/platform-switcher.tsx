"use client";

// Selector de empresa del Super Admin, en el menú lateral.
// Sólo aparece para el Super Admin.

import { useEffect, useState } from "react";
import Link from "next/link";
import { Building2, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/hooks/use-auth";

interface Acc { id: string; name: string; status: string }

export function PlatformSwitcher({ onNavigate }: { onNavigate?: () => void }) {
  const { account } = useAuth();
  const [me, setMe] = useState<{ isPlatformAdmin: boolean; aal2: boolean; homeAccountId?: string; inHome?: boolean } | null>(null);
  const [list, setList] = useState<Acc[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetch("/api/platform/me")
      .then((r) => r.json())
      .then(async (j) => {
        setMe(j);
        if (j.isPlatformAdmin && j.aal2) {
          const r = await fetch("/api/platform/accounts");
          const d = await r.json().catch(() => ({}));
          setList(d.accounts ?? []);
        }
      })
      .catch(() => {});
  }, []);

  if (!me?.isPlatformAdmin) return null;

  const change = async (id: string) => {
    if (!id || id === account?.id) return;
    setBusy(true);
    const home = id === me.homeAccountId;
    const r = home
      ? await fetch("/api/platform/home", { method: "POST" })
      : await fetch("/api/platform/switch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ account_id: id }),
        });
    if (r.ok) window.location.href = home ? "/analytics" : "/inbox";
    else {
      setBusy(false);
      toast.error("No se pudo cambiar de empresa");
    }
  };

  return (
    <div className="space-y-1.5 border-b border-border px-3 py-2">
      <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-primary">
        <Building2 className="h-3 w-3" /> Super Admin
      </p>
      {me.aal2 && list.length ? (
        <div className="flex items-center gap-1">
          <select
            value={account?.id ?? ""}
            onChange={(e) => void change(e.target.value)}
            disabled={busy}
            className="h-8 w-full rounded-md border bg-background px-2 text-xs font-medium"
            aria-label="Empresa"
          >
            {me.homeAccountId && <option value={me.homeAccountId}>★ SUPER ADMIN (todas las empresas)</option>}
            {list.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}{a.status === "paused" ? " (pausada)" : ""}
              </option>
            ))}
          </select>
          {busy && <Loader2 className="h-4 w-4 shrink-0 animate-spin" />}
        </div>
      ) : null}
      <Link href="/admin" onClick={onNavigate} className="block text-xs font-medium text-primary hover:underline">
        {me.aal2 ? "Panel de empresas →" : "Verificar código para cambiar de empresa →"}
      </Link>
    </div>
  );
}
