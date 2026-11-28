// Supabase Edge Function: fills word fields with AI for users signed in to Cloud backup.
// The logic is in enrich-core.mjs; this file only wires in Supabase auth, the daily quota, fetch and the settings.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { createHandler } from './enrich-core.mjs';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const AUTH_OPTIONS = { persistSession: false };

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: AUTH_OPTIONS });

// take_ai_quota (supabase/migrations) counts for auth.uid(), so it runs as the user, with the user's token
async function takeQuota(token: string, dailyLimit: number) {
    const asUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: AUTH_OPTIONS,
        global: { headers: { Authorization: `Bearer ${token}` } }
    });
    const { data, error } = await asUser.rpc('take_ai_quota', { daily_limit: dailyLimit });
    if (error) throw new Error(error.message);
    return data as number;
}

Deno.serve(createHandler({
    getUser: async (token: string) => (await supabase.auth.getUser(token)).data.user,
    takeQuota,
    fetch,
    env: Deno.env.toObject()
}));
