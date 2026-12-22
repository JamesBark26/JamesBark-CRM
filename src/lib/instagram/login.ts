// Instagram con inicio de sesión de Instagram (sin página de Facebook).
// Docs: developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login
//
// Requiere en la app de Meta el producto "API de Instagram con inicio de
// sesión de Instagram" y las variables INSTAGRAM_APP_ID / INSTAGRAM_APP_SECRET.

export const IG_GRAPH_VERSION = "v23.0";
export const IG_GRAPH = `https://graph.instagram.com/${IG_GRAPH_VERSION}`;
export const IG_STATE_COOKIE = "ig_oauth_state";
export const IG_SCOPES = ["instagram_business_basic", "instagram_business_manage_messages"].join(",");

export function igEnv() {
  const appId = process.env.INSTAGRAM_APP_ID;
  const appSecret = process.env.INSTAGRAM_APP_SECRET;
  return { appId, appSecret, ready: !!appId && !!appSecret };
}

export function igRedirectUri(requestUrl: string) {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? new URL(requestUrl).origin;
  return `${base.replace(/\/$/, "")}/api/instagram/callback`;
}

async function json(res: Response) {
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error || j.error_message) {
    const msg = j.error?.message ?? j.error_message ?? `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return j;
}

/** code → token de corta duración → token de larga duración (60 días). */
export async function exchangeInstagramCode(code: string, redirectUri: string) {
  const { appId, appSecret } = igEnv();
  const form = new URLSearchParams({
    client_id: appId!,
    client_secret: appSecret!,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
    code,
  });
  const short = await json(await fetch("https://api.instagram.com/oauth/access_token", { method: "POST", body: form }));
  const longUrl = new URL("https://graph.instagram.com/access_token");
  longUrl.searchParams.set("grant_type", "ig_exchange_token");
  longUrl.searchParams.set("client_secret", appSecret!);
  longUrl.searchParams.set("access_token", short.access_token);
  const long = await json(await fetch(longUrl));
  return {
    token: long.access_token as string,
    expiresAt: new Date(Date.now() + Number(long.expires_in ?? 5_184_000) * 1000),
  };
}

export async function getInstagramMe(token: string) {
  const url = new URL(`${IG_GRAPH}/me`);
  url.searchParams.set("fields", "user_id,username,name,profile_picture_url");
  url.searchParams.set("access_token", token);
  const me = await json(await fetch(url));
  // user_id = id de la cuenta profesional (el que llega en los webhooks).
  return { id: String(me.user_id ?? me.id), username: me.username as string | undefined };
}

export async function subscribeInstagramWebhooks(token: string) {
  const url = new URL(`${IG_GRAPH}/me/subscribed_apps`);
  url.searchParams.set("subscribed_fields", "messages,messaging_postbacks,messaging_seen");
  url.searchParams.set("access_token", token);
  await json(await fetch(url, { method: "POST" }));
}
