import { databaseProvider } from './databasePolicy';
import { getNeonPreviewDb, getNeonProductionDb } from './neonDb';
import { createClient } from '@supabase/supabase-js';

export function getDb() {
  const provider = databaseProvider();
  if (provider === 'neon-preview') return getNeonPreviewDb();
  if (provider === 'neon-production') return getNeonProductionDb();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase server variables are not configured');
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

// Schema is created once in Supabase SQL Editor. This function keeps the route API stable.
export async function ensureSchema() { return true; }
