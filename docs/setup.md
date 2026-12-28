# Setup guide

Steps only the admin can do (accounts, secrets, DNS). Do them in order; each step
says how to check it worked. Commands run from `energy-protector/`.

## 1. Supabase project

1. Sign up for a **new free Supabase org** (Quintice Org is at its 2-project limit) and
   create a project, region `ap-southeast-1` (Singapore, closest to Taiwan).
2. Link and apply the schema:
   ```sh
   supabase login
   supabase link --project-ref <project-ref>
   supabase db push
   ```
3. Copy `.env.example` to `.env.local`; fill `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`
   (Project Settings → API).
4. Allow yourself to create viewers: `npm run ep add-admin <your-email>`.

Check: Table Editor shows your email in `admins`. The label tables stay empty until the first viewer exists.

## 2. Google Cloud (YouTube access)

1. Create a Google Cloud project; enable **YouTube Data API v3**.
2. OAuth consent screen: External, add scope `.../auth/youtube`, then **Publish app**
   ("In production"). Skip verification; you will see an "unverified app" warning once.
   This stops refresh tokens expiring after 7 days.
3. Credentials → OAuth client ID → **Desktop app**. Put its ID and secret in `.env.local`
   as `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
4. Finish steps 4 and 5, sign in to the UI and create a viewer (e.g. your parents) under 觀看者.
5. Creating a viewer leads to Google: sign in as the account their TV uses (choose the right channel if
   it asks) and continue past the warning. The token is stored encrypted in the database. Needs step 5.3;
   without it, use `npm run ep -- link --viewer <name>`.
6. Import their subscriptions: `npm run ep -- import-subs --viewer <name>`.

Check: `link` prints the parents' channel name; `sources` now has rows with `enabled = false`.

## 3. Resend (failure email)

Create a Resend account and API key. Until you verify a domain, the sender
`onboarding@resend.dev` can only email the address you signed up with, which is enough
for alerts to yourself.

## 4. Edge Functions

```sh
supabase secrets set \
  GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... \
  CRON_SECRET=$(openssl rand -hex 32) \
  RESEND_API_KEY=... ALERT_EMAIL=<your-email> \
  ALLOWED_ORIGIN=https://<your-domain>
supabase functions deploy daily-sync --no-verify-jwt
supabase functions deploy add-source
supabase functions deploy channel-previews
supabase functions deploy junk-cleanup
supabase functions deploy extension --no-verify-jwt
```

Then open `supabase/setup/schedule-daily-sync.sql`, fill the function URL and the same
`CRON_SECRET`, and run it in the SQL Editor (runs daily at 05:00 Taipei time).

Check: `select * from cron.job;` lists `energy-protector-daily-sync`.

## 5. Admin sign-in and Vercel

1. Google Cloud → Credentials → OAuth client ID → **Web application**. Authorized redirect
   URI: `https://<project-ref>.supabase.co/auth/v1/callback`.
2. Supabase → Authentication → Providers → Google: paste the web client ID and secret.
3. Linking YouTube from the site uses the same web client. Add these authorized redirect URIs to it:
   `https://<your-domain>/youtube/callback` and `http://localhost:8080/youtube/callback`. Then set the Edge
   Function secrets `GOOGLE_WEB_CLIENT_ID` and `GOOGLE_WEB_CLIENT_SECRET`, and run
   `supabase functions deploy youtube-link`.
4. Supabase → Authentication → URL Configuration: Site URL `https://<your-domain>`; add
   `http://localhost:8080` to redirect URLs for local development.
5. Vercel: import the repo, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (only these two;
   never the service key or a YouTube token) for Production and Preview, then
   Settings → Domains → add your domain and create the DNS record Vercel shows.

## 6. AI labelling

1. Create an API key in the [Claude Console](https://platform.claude.com/settings/keys) and set a monthly spend limit there.
2. Add it as the Edge Function secret `ANTHROPIC_API_KEY`, then `supabase functions deploy ai-labels`.
3. Optional secret: `AI_LABEL_MODEL` (default `claude-opus-5-6`). The free allowance is `viewers.ai_monthly_limit` (default 200 credits a month). To exempt an
   account: `insert into public.ai_unlimited_accounts (email) values ('someone@example.com');` (lower case; never commit real addresses).

## 7. On the parents' TV (once)

1. YouTube → Settings → pause **watch history** (tell them first).
2. On AI-drama channels still on the home screen: ⋮ → **不要推薦這個頻道**.
3. Check that the playlists appear under 媒體庫 → 播放清單.
