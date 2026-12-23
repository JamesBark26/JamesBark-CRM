// Instagram sin página de Facebook, con el "inicio de sesión unificado" de Meta
// (Facebook Login para empresas + configuración con activo "Cuenta de Instagram").
// Usa la misma app (NEXT_PUBLIC_META_APP_ID / META_APP_SECRET). El token es de
// usuario del sistema y no caduca.

export const IG_GRAPH_VERSION = "v23.0";
// graph.instagram.com: sólo para conexiones antiguas hechas con el sistema viejo.
export const IG_GRAPH = `https://graph.instagram.com/${IG_GRAPH_VERSION}`;
export const FB_GRAPH = `https://graph.facebook.com/${IG_GRAPH_VERSION}`;
export const IG_STATE_COOKIE = "ig_oauth_state";
// Configuración creada en Meta → API de Instagram → inicio de sesión unificado.
const DEFAULT_CONFIG_ID = "1214680760991401";

export function igEnv() {
  const appId = process.env.NEXT_PUBLIC_META_APP_ID;
  const appSecret = process.env.META_APP_SECRET;
  const configId = process.env.INSTAGRAM_LOGIN_CONFIG_ID || DEFAULT_CONFIG_ID;
  return { appId, appSecret, configId, ready: !!appId && !!appSecret && !!configId };
}

export function igRedirectUri(requestUrl: string) {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? new URL(requestUrl).origin;
  return `${base.replace(/\/$/, "")}/api/instagram/callback`;
}

export function igAuthorizeUrl(requestUrl: string, state: string) {
  const { appId, configId } = igEnv();
  const url = new URL(`https://www.facebook.com/${IG_GRAPH_VERSION}/dialog/oauth`);
  url.searchParams.set("client_id", appId!);
  url.searchParams.set("config_id", configId);
  url.searchParams.set("redirect_uri", igRedirectUri(requestUrl));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("override_default_response_type", "true");
  url.searchParams.set("state", state);
  return url.toString();
}

async function json(res: Response) {
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) {
    const msg = j.error?.message ?? `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return j;
}

/** code → token (usuario del sistema, no caduca). */
export async function exchangeInstagramCode(code: string, redirectUri: string) {
  const { appId, appSecret } = igEnv();
  const url = new URL(`${FB_GRAPH}/oauth/access_token`);
  url.searchParams.set("client_id", appId!);
  url.searchParams.set("client_secret", appSecret!);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("code", code);
  const j = await json(await fetch(url));
  const expiresIn = Number(j.expires_in ?? 0);
  return {
    token: j.access_token as string,
    expiresAt: expiresIn > 0 ? new Date(Date.now() + expiresIn * 1000) : null,
  };
}

/** Cuentas de Instagram que el usuario autorizó (vía debug_token y, si no, vía páginas). */
export async function getAuthorizedInstagramIds(token: string): Promise<string[]> {
  const { appId, appSecret } = igEnv();
  const ids = new Set<string>();
  try {
    const url = new URL(`${FB_GRAPH}/debug_token`);
    url.searchParams.set("input_token", token);
    url.searchParams.set("access_token", `${appId}|${appSecret}`);
    const d = await json(await fetch(url));
    for (const g of d.data?.granular_scopes ?? []) {
      if (String(g.scope).startsWith("instagram_")) for (const id of g.target_ids ?? []) ids.add(String(id));
    }
  } catch (e) {
    console.error("[instagram] debug_token failed:", e);
  }
  if (!ids.size) {
    try {
      const url = new URL(`${FB_GRAPH}/me/accounts`);
      url.searchParams.set("fields", "instagram_business_account");
      url.searchParams.set("access_token", token);
      const d = await json(await fetch(url));
      for (const p of d.data ?? []) if (p.instagram_business_account?.id) ids.add(String(p.instagram_business_account.id));
    } catch {
      /* sin páginas: normal en cuentas sin página */
    }
  }
  return [...ids];
}

export async function getInstagramAccount(id: string, token: string) {
  const url = new URL(`${FB_GRAPH}/${id}`);
  url.searchParams.set("fields", "id,username,name");
  url.searchParams.set("access_token", token);
  const me = await json(await fetch(url));
  return { id: String(me.id ?? id), username: me.username as string | undefined };
}

/** Suscribe la cuenta de Instagram al webhook de la app (mensajes). No lanza error. */
export async function subscribeInstagramWebhooks(id: string, token: string) {
  try {
    const url = new URL(`${FB_GRAPH}/${id}/subscribed_apps`);
    url.searchParams.set("subscribed_fields", "messages,messaging_postbacks,messaging_seen");
    url.searchParams.set("access_token", token);
    await json(await fetch(url, { method: "POST" }));
    return true;
  } catch (e) {
    console.error("[instagram] subscribed_apps failed:", e);
    return false;
  }
}
