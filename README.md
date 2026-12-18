# AI Bot — Cloudflare Preview

A Cloudflare-native implementation of the original README concept.

## Architecture
- Cloudflare Worker: Telegram webhook, Gemini integration, admin API and video playback.
- Shared D1 database `telegram-video-hub-preview-vault`: this app uses only its dedicated `videos` and `logs` tables. Existing tables and records are preserved.
- Dedicated R2 bucket `ai-bot-preview-videos`: video object storage for this app.
- Worker Static Assets: mobile-first admin UI and watch pages.

## Preview safety
This branch is for Preview only. Do not deploy to Production, change DNS, or expose the Telegram bot until credentials, automated checks and smoke tests are complete. The admin API requires `ADMIN_TOKEN`; Telegram webhook requests can require `TELEGRAM_WEBHOOK_SECRET`. Preview URLs are public unless access controls are configured.

## Existing Cloudflare resources
- D1 database: `telegram-video-hub-preview-vault` (existing shared database; only `videos` and `logs` plus their indexes were added for this app).
- R2 bucket: `ai-bot-preview-videos` (dedicated to this app).
- Worker name: `ai-bot-preview`.
- No Production deployment or DNS change is part of this setup.

## Secrets required before Telegram integration
Configure these as Worker secrets using the protected Cloudflare interface or Wrangler's secure prompt; never commit values:
- `BOT_TOKEN`
- `GEMINI_API_KEY`
- `ADMIN_TOKEN`
- `TELEGRAM_WEBHOOK_SECRET`

Optional variable:
- `PUBLIC_BASE_URL`: set to the final Preview Worker URL after deployment. Otherwise the webhook request origin is used for watch links.

## Local checks
1. Install dependencies with `npm install`.
2. Run `npm run build`.
3. Run `npm run typecheck`.
4. Run `npm test`.

## API
- `GET /api/health`
- `POST /api/telegram/webhook`
- `GET /api/admin/overview` (Bearer token)
- `GET /api/catalog?limit=50&offset=0` (Bearer `ADMIN_TOKEN`; returns stable `playback_url`, `direct_url`, and source metadata for HGXXX)
- `GET /api/catalog?resolve=1&limit=10` (Bearer `ADMIN_TOKEN`; resolves supported 51cg/HC.Clip pages to direct MP4/HLS URLs, with a maximum of 10 upstream resolutions per request)
- `DELETE /api/admin/videos/:id` (Bearer token)
- `GET /watch/:id`
- `GET /media/:id`

The authenticated catalog API returns up to 100 records per page for HGXXX integration; when `resolve=1` is supplied, it resolves up to 10 supported provider pages per request. Stored videos support byte-range requests for playback and seeking. Direct MP4, WebM, OGV and HLS links, supported 51cg article links, and HC.Clip watch links can play on the watch page. The original source link remains available. External playback depends on the source allowing browser access (including CORS for HLS).

## Current validation gaps
- GitHub Actions run `50084279027` failed before exposing job steps or logs; the runner did not provide evidence that build/typecheck/tests ran.
- No successful local or remote test run is recorded yet.
- Worker deployment, Preview URL, Telegram webhook and secret configuration are still pending.
- Telegram Bot API file download is limited by Telegram's hosted Bot API; large files need a separately operated Local Bot API Server or another upload path.
