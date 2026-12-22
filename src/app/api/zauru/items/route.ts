// GET /api/zauru/items?q=texto&stock=1 — inventario de Zauru (BRANDROOM).
import { NextResponse } from "next/server";
import { getCurrentAccount, toErrorResponse } from "@/lib/auth/account";
import { getInventory, ZauruEntityError, ZauruNotConfiguredError } from "@/lib/zauru/client";

export const dynamic = "force-dynamic";

function norm(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export async function GET(request: Request) {
  let accountId: string;
  try {
    accountId = (await getCurrentAccount()).accountId;
  } catch (err) {
    return toErrorResponse(err);
  }
  try {
    const url = new URL(request.url);
    const q = norm(url.searchParams.get("q") ?? "").trim();
    const onlyStock = url.searchParams.get("stock") === "1";
    const refresh = url.searchParams.get("refresh") === "1";
    const all = await getInventory(accountId, refresh);
    const words = q.split(/\s+/).filter(Boolean);
    const items = all
      .filter((it) => (onlyStock ? it.stock > 0 : true))
      .filter((it) => {
        if (!words.length) return true;
        const hay = norm(`${it.name} ${it.code ?? ""} ${it.category}`);
        return words.every((w) => hay.includes(w));
      })
      .slice(0, 80);
    return NextResponse.json({ items, total: all.length });
  } catch (err) {
    const status = err instanceof ZauruEntityError ? 409 : err instanceof ZauruNotConfiguredError ? 404 : 502;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error con Zauru" },
      { status },
    );
  }
}
