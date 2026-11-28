# enrich: fill word fields with AI

The Add form's "✦ Fill" / "✦ Improve" button and the ✦ button of each field call this Supabase Edge Function. It accepts only users signed in to Cloud backup, takes one request from the user's daily AI limit and asks an AI model (Groq, free tier) for the requested fields. The AI key lives in Supabase secrets and never reaches the app or this repo.

The daily limit is counted in the database by `take_ai_quota()` (`supabase/migrations/*_ai_quota.sql`), called with the user's own token; no service key is used. Over the limit the function answers 429; a successful answer carries `remaining`, the requests left today (UTC).

## Go live

1. **Groq key**: sign in at https://console.groq.com, open API Keys, create a key and copy it.
2. **Daily limit table**: in the Supabase dashboard open SQL Editor, paste `supabase/migrations/20261128200000_ai_quota.sql` and run it once.
3. **Secrets**: in the Supabase dashboard open the project, then Edge Functions → Secrets, and add:
   - `AI_API_KEY`: the Groq key (required)
   - `AI_MODEL`: optional, default `openai/gpt-oss-120b`
   - `AI_BASE_URL`: optional, default `https://api.groq.com/openai/v1`. Any OpenAI-compatible provider works; change these two settings to switch.
   - `AI_DAILY_LIMIT`: optional, AI requests per user a day, default `80`.
4. **Deploy** from the repo root (needs Node; the first command opens the browser to sign in):
   ```
   npx supabase login
   npx supabase functions deploy enrich --project-ref jubhtxkygbxkdafiabps --no-verify-jwt
   ```
   `--no-verify-jwt` is needed: the function checks the user's sign-in itself, and Supabase's gateway check works only with the legacy anon key, not the publishable key the app uses.

   Without a terminal: Dashboard → Edge Functions → Deploy a new function → Via Editor, name it `enrich`, paste `index.ts` and add `enrich-core.mjs` as a second file with that exact name, then deploy. In the function's settings turn off "Verify JWT with legacy secret". If the editor offers no second file, use the commands above.

Redeploy after changing either file. Changing a secret needs no redeploy.

Already live from before the daily limit: run step 2, then redeploy (step 4). Until the SQL runs, every AI request fails with "AI limit check failed".

## Check

Sign in to Cloud backup in the app, open Add, type a word and press ✦ Fill. Today's usage is in Dashboard → Table Editor → `ai_usage`. Errors appear as a short message in the app; details are in Dashboard → Edge Functions → enrich → Logs.

The function accepts requests only from https://dobryizuk.github.io and localhost.
