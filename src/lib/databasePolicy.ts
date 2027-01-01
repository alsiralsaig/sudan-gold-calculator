/** Preview must never silently fall back to the live Supabase database. */
export function databaseProvider(env: Record<string, string | undefined> = process.env): 'supabase' | 'neon-preview' | 'neon-production' {
  const provider = env.GOLD_DATABASE_PROVIDER || 'supabase';
  if (env.VERCEL_ENV === 'preview') {
    if (provider !== 'neon-preview') throw new Error('Preview database isolation is not configured');
    return 'neon-preview';
  }
  if (provider === 'neon-production') {
    if (env.VERCEL_ENV !== 'production' || env.GOLD_NEON_PRODUCTION_ENABLED !== '1') {
      throw new Error('Neon production activation is not approved');
    }
    return 'neon-production';
  }
  if (provider !== 'supabase') throw new Error('Neon preview mode is forbidden outside Vercel Preview');
  return 'supabase';
}
export function isPreviewEnvironment(): boolean { return process.env.VERCEL_ENV === 'preview'; }
