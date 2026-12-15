// Web Push (RFC 8030/8291/8292) sin dependencias: VAPID con ES256 y
// cifrado aes128gcm usando node:crypto.
import crypto from "node:crypto";

export interface PushSub {
  endpoint: string;
  p256dh: string;
  auth: string;
}

const b64u = (b: Buffer) => b.toString("base64url");

function vapidKeys() {
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const d = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !d) throw new Error("VAPID no configurado");
  const raw = Buffer.from(pub, "base64url");
  const key = crypto.createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      d,
      x: b64u(raw.subarray(1, 33)),
      y: b64u(raw.subarray(33, 65)),
    },
    format: "jwk",
  });
  return { pub, key };
}

function vapidAuth(endpoint: string) {
  const { pub, key } = vapidKeys();
  const aud = new URL(endpoint).origin;
  const header = b64u(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = b64u(
    Buffer.from(
      JSON.stringify({
        aud,
        exp: Math.floor(Date.now() / 1000) + 12 * 3600,
        sub: process.env.VAPID_SUBJECT || "mailto:soporte@wgroup.com.gt",
      }),
    ),
  );
  const data = `${header}.${payload}`;
  const sig = crypto.sign("sha256", Buffer.from(data), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${data}.${b64u(sig)}, k=${pub}`;
}

function encrypt(sub: PushSub, plaintext: Buffer) {
  const uaPublic = Buffer.from(sub.p256dh, "base64url");
  const authSecret = Buffer.from(sub.auth, "base64url");
  const ecdh = crypto.createECDH("prime256v1");
  const asPublic = ecdh.generateKeys();
  const shared = ecdh.computeSecret(uaPublic);

  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync("sha256", shared, authSecret, keyInfo, 32));
  const salt = crypto.randomBytes(16);
  const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));

  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([plaintext, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);

  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

/** Envía un push. Devuelve el status HTTP (404/410 = suscripción vencida). */
export async function sendPush(sub: PushSub, payload: unknown): Promise<number> {
  const body = encrypt(sub, Buffer.from(JSON.stringify(payload)));
  const res = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      Authorization: vapidAuth(sub.endpoint),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: "86400",
      Urgency: "high",
    },
    body,
  });
  return res.status;
}
