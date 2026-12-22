"use client";

// Verificación en dos pasos (TOTP) para el Super Admin.
// - Sin factor: muestra el QR para registrarlo en Google Authenticator / Authy.
// - Con factor: pide el código de 6 dígitos para elevar la sesión (AAL2).

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function MfaGate({ children }: { children: React.ReactNode }) {
  const supabase = useMemo(() => createClient(), []);
  const [state, setState] = useState<"loading" | "enroll" | "verify" | "ok">("loading");
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel === "aal2") return setState("ok");
    const { data: factors } = await supabase.auth.mfa.listFactors();
    const totp = factors?.totp?.find((f) => f.status === "verified");
    if (totp) {
      setFactorId(totp.id);
      setState("verify");
      return;
    }
    // Limpia registros a medias y empieza uno nuevo.
    for (const f of factors?.all ?? []) {
      if (f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "Wgroup CRM" });
    if (error || !data) {
      toast.error(error?.message ?? "No se pudo iniciar la verificación");
      return;
    }
    setFactorId(data.id);
    setQr(data.totp.qr_code);
    setSecret(data.totp.secret);
    setState("enroll");
  }, [supabase]);

  useEffect(() => {
    void check();
  }, [check]);

  const confirm = async () => {
    if (!factorId || code.length < 6) return;
    setBusy(true);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    setBusy(false);
    if (error) {
      toast.error("Código incorrecto, intenta de nuevo");
      setCode("");
      return;
    }
    toast.success("Verificado");
    setState("ok");
  };

  if (state === "ok") return <>{children}</>;
  if (state === "loading") {
    return (
      <div className="flex flex-1 items-center justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-md space-y-4 p-6">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-6 w-6 text-primary" />
        <h1 className="text-lg font-bold">Verificación en dos pasos</h1>
      </div>
      {state === "enroll" ? (
        <>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>Instala <b>Google Authenticator</b> o <b>Authy</b> en tu teléfono.</li>
            <li>Toca <b>+</b> y escanea este código.</li>
            <li>Escribe el código de 6 dígitos que aparece en la app.</li>
          </ol>
          {qr && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt="Código QR" className="mx-auto h-48 w-48 rounded-lg bg-white p-2" />
          )}
          {secret && (
            <p className="break-all text-center text-xs text-muted-foreground">
              Si no puedes escanear, escribe esta clave: <code>{secret}</code>
            </p>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Abre tu app de autenticación y escribe el código de 6 dígitos de <b>Wgroup CRM</b>.
        </p>
      )}
      <div className="flex gap-2">
        <Input
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          onKeyDown={(e) => e.key === "Enter" && void confirm()}
          placeholder="123456"
          className="text-center text-lg tracking-widest"
        />
        <Button onClick={() => void confirm()} disabled={busy || code.length < 6}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Confirmar
        </Button>
      </div>
    </div>
  );
}
