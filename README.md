# Tariani Voice

A Gemini-powered story and study app with online voice narration. Supabase manages email/password and Google sign-in; visitors never receive the Gemini API key.

## Configure locally

1. Create a Supabase project and copy its project URL and public anon/publishable key from the project API settings.
2. Copy `.env.example` to `.env`. Set `SUPABASE_URL` and `SUPABASE_ANON_KEY` for the server, and set the same values in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for the browser build.
3. Set a **new, unexposed** Gemini API key in `GEMINI_API_KEY`. Keep `.env` private and never commit it. Never put a Supabase service-role key in the browser or share credentials in chat.
4. In Supabase Auth settings, enable Email and Google providers. For Google, add the callback URL shown by Supabase to your Google OAuth client. Set the Supabase Site URL to `http://localhost:5173` and allow that URL plus your deployed site URL in the redirect URL list.
5. Run `npm run dev` and open the local URL printed by Vite. Restart Vite after changing `.env`.

Users must sign in before story, study, or cloud speech requests. The server verifies each Supabase access token with Supabase before calling Gemini; no service-role key is needed. New accounts may need to confirm their email before signing in. Password reset is handled by Supabase email. Google OAuth requires both the Supabase provider setup and matching redirect URLs; temporary Cloudflare Tunnel hostnames must be added to the allowed redirects and can change.

The app uses Gemini to write stories, create a study guide from a public YouTube URL, and generate downloadable speech. Study mode accepts the video link directly; no transcript paste is required. Video analysis runs as a background Gemini job, so a long analysis does not keep one web request open. Job status is held in server memory and is lost if the server restarts. Gemini's YouTube URL feature is currently preview, works only for videos the API can access, and its availability, rate limits, and pricing may change. Gemini TTS supports voice presets and prompt-guided accents; accent imitation is best-effort, not a guarantee.

The server also offers optional Microsoft/system voices and Mithi local voices. System voices play in the browser and cannot be exported. Mithi runs on the visitor's device and can be slower, but creates WAV audio without cloud TTS.

## Build and run for Cloudflare Tunnel

1. Configure `.env` as above before building; Vite embeds the `VITE_SUPABASE_*` public settings in the client bundle.
2. Run `npm run build`.
3. Run `npm start` to serve the built site and private Gemini API on port `3000` (`PORT` and `HOST` can be set in `.env`).
4. In another terminal, run `cloudflared tunnel --url http://127.0.0.1:3000`.

The computer and server must stay running while the tunnel is in use. A tunnel exposes the app; it is not production hosting or a cost-control service.

The server has in-memory limits (100 Gemini requests per server process per UTC day by default, 15 per IP per UTC day, and 6 per IP per minute). The browser also shows a five-action daily demo allowance, but local storage can be cleared. Server counters reset when the process restarts and are not a replacement for durable user accounts, billing alerts, or database-backed quotas. Configure a spending budget with the provider before sharing the public URL.

An ad-space placeholder is present, but there are no active ad scripts or earnings. You need an approved ad provider and must follow its policies; ad income is not guaranteed and may not cover Gemini usage.

Production hosting must send `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless` for the optional Mithi WebAssembly runtime; `npm start`, Vite dev, and Vite preview set these headers.

Mithi's model is Apache-2.0. Its browser runtime includes third-party components with their own licenses, including GPL-3.0 eSpeak NG; see [the notices](./public/mithi/THIRD-PARTY-NOTICES.md) before redistributing or deploying.

Official references: [Gemini video understanding](https://ai.google.dev/gemini-api/docs/video-understanding), [Gemini speech generation](https://aistudio.google.com/docs/speech-generation).
