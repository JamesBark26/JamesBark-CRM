// POST   /api/account/logo (multipart, campo "file") — sube el logo de la marca. Admin+.
// DELETE /api/account/logo — vuelve al logo genérico.
import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};

export async function POST(request: Request) {
  try {
    const ctx = await requireRole("admin");
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Falta el archivo" }, { status: 400 });
    const ext = TYPES[file.type];
    if (!ext) return NextResponse.json({ error: "Usa PNG, JPG, WEBP o SVG" }, { status: 400 });
    if (file.size > 2 * 1024 * 1024) return NextResponse.json({ error: "Máximo 2 MB" }, { status: 400 });

    const db = createServiceClient();
    const path = `${ctx.accountId}/logo-${Date.now()}.${ext}`;
    const { error: upErr } = await db.storage
      .from("brand-logos")
      .upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: true });
    if (upErr) throw upErr;
    const { data } = db.storage.from("brand-logos").getPublicUrl(path);
    const { error } = await db.from("accounts").update({ logo_url: data.publicUrl }).eq("id", ctx.accountId);
    if (error) throw error;
    return NextResponse.json({ logo_url: data.publicUrl });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE() {
  try {
    const ctx = await requireRole("admin");
    const { error } = await createServiceClient().from("accounts").update({ logo_url: null }).eq("id", ctx.accountId);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
