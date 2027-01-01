/** Deployment-scoped safeguard, NOT a database lock or a freeze of older deployments. */
export function writesPaused(env: Record<string, string | undefined> = process.env): boolean {
  const value = (env.GOLD_WRITES_PAUSED || '').trim().toLowerCase();
  // Unknown nonempty values fail closed to avoid silently permitting writes.
  return !['', '0', 'false', 'off'].includes(value);
}

export function maintenanceResponse(): Response | null {
  if (!writesPaused()) return null;
  return Response.json({
    ok: false,
    success: false,
    code: 'maintenance-read-only',
    message: 'الحفظ السحابي متوقف مؤقتاً للصيانة. احتفظ ببيانات جهازك ولا تمسحها؛ حاول لاحقاً.',
  }, { status: 503, headers: {
    'Cache-Control': 'no-store, private',
    'Retry-After': '300',
    'X-Content-Type-Options': 'nosniff',
  } });
}
