"use client";

// Instalación como app (Android: botón; iPhone: instrucciones) y
// activación de notificaciones push en este dispositivo.

import { useCallback, useEffect, useState } from "react";
import { Bell, Download, Share, X } from "lucide-react";
import { toast } from "sonner";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

function urlB64ToUint8Array(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

function isStandalone() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function isIOS() {
  const ua = navigator.userAgent;
  return /iphone|ipad|ipod/i.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
}

const dismissedKey = (k: string) => `pwa-dismissed-${k}`;
function wasDismissed(k: string) {
  try {
    const t = Number(localStorage.getItem(dismissedKey(k)) || 0);
    return Date.now() - t < 7 * 86_400_000; // vuelve a mostrarse en 7 días
  } catch {
    return false;
  }
}
function dismiss(k: string) {
  try {
    localStorage.setItem(dismissedKey(k), String(Date.now()));
  } catch {
    /* noop */
  }
}

export function PwaSetup() {
  const [installEvt, setInstallEvt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIOS, setShowIOS] = useState(false);
  const [showPush, setShowPush] = useState(false);
  const [busy, setBusy] = useState(false);

  const saveSubscription = useCallback(async (reg: ServiceWorkerRegistration) => {
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlB64ToUint8Array(VAPID),
      });
    }
    await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sub.toJSON()),
    });
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    void navigator.serviceWorker.register("/sw.js").then(async (reg) => {
      const pushOk = "PushManager" in window && "Notification" in window && !!VAPID;
      if (!pushOk) return;
      if (Notification.permission === "granted") {
        // Re-sincroniza la suscripción (puede haber cambiado).
        await saveSubscription(reg).catch(() => {});
      } else if (Notification.permission === "default" && !wasDismissed("push")) {
        // En iPhone sólo funciona con la app instalada.
        if (!isIOS() || isStandalone()) setShowPush(true);
      }
    });

    const onPrompt = (e: Event) => {
      e.preventDefault();
      if (!wasDismissed("install")) setInstallEvt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    const onInstalled = () => setInstallEvt(null);
    window.addEventListener("appinstalled", onInstalled);

    if (isIOS() && !isStandalone() && !wasDismissed("ios")) setShowIOS(true);

    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [saveSubscription]);

  const enablePush = async () => {
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        toast.error("No se activaron las notificaciones. Puedes activarlas en los ajustes del navegador.");
        setShowPush(false);
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      await saveSubscription(reg);
      toast.success("Notificaciones activadas en este dispositivo");
      setShowPush(false);
    } catch (e) {
      console.error(e);
      toast.error("No se pudieron activar las notificaciones");
    } finally {
      setBusy(false);
    }
  };

  const install = async () => {
    if (!installEvt) return;
    await installEvt.prompt();
    await installEvt.userChoice.catch(() => null);
    setInstallEvt(null);
  };

  const card =
    "pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-xl border bg-background p-3 text-sm shadow-lg";
  const closeBtn = "ml-1 shrink-0 rounded p-1 text-muted-foreground hover:bg-muted";

  if (!installEvt && !showIOS && !showPush) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {installEvt && (
        <div className={card}>
          <Download className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <div className="flex-1">
            <p className="font-semibold">Instala James Bark CRM</p>
            <p className="text-xs text-muted-foreground">Ábrelo como app desde tu pantalla de inicio.</p>
          </div>
          <button
            type="button"
            onClick={() => void install()}
            className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
          >
            Instalar
          </button>
          <button type="button" aria-label="Cerrar" className={closeBtn} onClick={() => { dismiss("install"); setInstallEvt(null); }}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {showIOS && (
        <div className={card}>
          <Share className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <div className="flex-1">
            <p className="font-semibold">Instala la app en tu iPhone</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-xs text-muted-foreground">
              <li>Abre esta página en <b>Safari</b>.</li>
              <li>Toca <b>Compartir</b> <Share className="inline h-3 w-3" /> (abajo en el centro).</li>
              <li>Elige <b>Agregar a pantalla de inicio</b> y toca <b>Agregar</b>.</li>
              <li>Abre la app desde el ícono y activa las notificaciones.</li>
            </ol>
          </div>
          <button type="button" aria-label="Cerrar" className={closeBtn} onClick={() => { dismiss("ios"); setShowIOS(false); }}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {showPush && (
        <div className={card}>
          <Bell className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <div className="flex-1">
            <p className="font-semibold">Activa las notificaciones</p>
            <p className="text-xs text-muted-foreground">Te avisamos cuando te escriba un cliente o te asignen un chat.</p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void enablePush()}
            className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-60"
          >
            Activar
          </button>
          <button type="button" aria-label="Cerrar" className={closeBtn} onClick={() => { dismiss("push"); setShowPush(false); }}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
