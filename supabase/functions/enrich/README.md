# enrich: Fill with AI

The Add form's "Fill with AI" button calls this Supabase Edge Function. It accepts only users signed in to Cloud backup and asks an AI model (Groq, free tier) for the fields the user ticked. The AI key lives in Supabase secrets and never reaches the app or this repo.

## Go live

1. **Groq key**: sign in at https://console.groq.com, open API Keys, create a key and copy it.
2. **Secrets**: in the Supabase dashboard open the project, then Edge Functions → Secrets, and add:
   - `AI_API_KEY`: the Groq key (required)
   - `AI_MODEL`: optional, default `openai/gpt-oss-120b`
   - `AI_BASE_URL`: optional, default `https://api.groq.com/openai/v1`. Any OpenAI-compatible provider works; change these two settings to switch.
3. **Deploy** from the repo root (needs Node; the first command opens the browser to sign in):
   ```
   npx supabase login
   npx supabase functions deploy enrich --project-ref jubhtxkygbxkdafiabps --no-verify-jwt
   ```
   `--no-verify-jwt` is needed: the function checks the user's sign-in itself, and Supabase's gateway check works only with the legacy anon key, not the publishable key the app uses.

   Without a terminal: Dashboard → Edge Functions → Deploy a new function → Via Editor, name it `enrich`, paste `index.ts` and add `enrich-core.mjs` as a second file with that exact name, then deploy. In the function's settings turn off "Verify JWT with legacy secret". If the editor offers no second file, use the commands above.

Redeploy after changing either file. Changing a secret needs no redeploy.

## Check

Sign in to Cloud backup in the app, open Add, type a word and press Fill with AI. Errors appear as a short message in the app; details are in Dashboard → Edge Functions → enrich → Logs.

The function accepts requests only from https://dobryizuk.github.io and localhost.
