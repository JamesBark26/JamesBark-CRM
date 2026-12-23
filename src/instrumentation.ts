// Monitoreo: todo console.error del servidor y cada error no capturado se
// guarda en platform_error_log (lo ve el Super Admin en /admin). Con límite
// para no saturar la base de datos.

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { installErrorCapture } = await import("./lib/service/error-log");
  installErrorCapture();
}

export async function onRequestError(
  err: unknown,
  request: { path: string; method: string },
) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { logPlatformError } = await import("./lib/service/error-log");
  await logPlatformError(`${request.method} ${request.path}`, err);
}
