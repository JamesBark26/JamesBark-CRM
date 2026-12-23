// Guarda errores del servidor en platform_error_log (máx. 30 por minuto,
// sin repetir el mismo mensaje en 60 s). Nunca lanza errores.
import { createServiceClient } from "@/lib/supabase/service";

const recent = new Map<string, number>();
let windowStart = 0;
let windowCount = 0;
let installed = false;

function text(v: unknown): string {
  if (v instanceof Error) return v.message;
  if (typeof v === "string") return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

export async function logPlatformError(source: string, ...parts: unknown[]) {
  try {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return;
    const message = parts.map(text).join(" ").slice(0, 1000);
    if (!message) return;
    const now = Date.now();
    const key = `${source}|${message.slice(0, 200)}`;
    if ((recent.get(key) ?? 0) > now - 60_000) return;
    if (now - windowStart > 60_000) {
      windowStart = now;
      windowCount = 0;
    }
    if (++windowCount > 30) return;
    recent.set(key, now);
    if (recent.size > 500) recent.clear();
    const err = parts.find((p) => p instanceof Error) as Error | undefined;
    await createServiceClient()
      .from("platform_error_log")
      .insert({ source: source.slice(0, 200), message, detail: err?.stack?.slice(0, 4000) ?? null });
  } catch {
    /* el monitoreo nunca debe romper la app */
  }
}

export function installErrorCapture() {
  if (installed) return;
  installed = true;
  const original = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    original(...args);
    const first = typeof args[0] === "string" ? args[0] : "";
    const tag = /^\[([^\]]+)\]/.exec(first)?.[1] ?? "servidor";
    void logPlatformError(tag, ...args);
  };
}
