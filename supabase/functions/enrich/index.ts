// Supabase Edge Function: fills word fields with AI for users signed in to Cloud backup.
// The logic is in enrich-core.mjs; this file only wires in Supabase auth, fetch and the settings.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { createHandler } from './enrich-core.mjs';

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false }
});

Deno.serve(createHandler({
    getUser: async (token: string) => (await supabase.auth.getUser(token)).data.user,
    fetch,
    env: Deno.env.toObject()
}));
