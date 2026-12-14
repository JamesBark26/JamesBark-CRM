// Cliente mínimo para la API de Zauru (https://app.zauru.com).
// Credenciales sólo desde variables de entorno del servidor.

const BASE = "https://app.zauru.com";

export function getZauruEnv() {
  const email = process.env.ZAURU_USER_EMAIL;
  const token = process.env.ZAURU_USER_TOKEN;
  const entityId = process.env.ZAURU_ENTITY_ID;
  if (!email || !token) throw new Error("Zauru no está configurado");
  return { email, token, entityId };
}

export interface ZauruResult {
  path: string;
  status: number;
  ok: boolean;
  data: unknown;
}

export async function zauruFetch(
  path: string,
  init: RequestInit = {},
): Promise<ZauruResult> {
  const { email, token } = getZauruEnv();
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      "Content-type": "application/json",
      "X-User-Email": email,
      "X-User-Token": token,
      ...(init.headers ?? {}),
    },
    cache: "no-store",
    redirect: "manual",
  });
  const text = await res.text();
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    data = text.slice(0, 500);
  }
  return { path, status: res.status, ok: res.ok, data };
}
