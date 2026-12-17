# AI Bot — Cloudflare Preview

A Cloudflare-native implementation of the original README concept.

## Architecture
- Cloudflare Worker: Telegram webhook, Gemini integration, admin API and video playback.
- D1: video metadata and Telegram activity logs.
- R2: video object storage.
- Worker Static Assets: mobile-first admin UI and watch pages.

## Preview safety
This repository branch is intended for Preview only. Do not deploy to production or expose the bot until credentials, migrations and smoke tests are complete. The admin API requires `ADMIN_TOKEN`; Telegram webhook requests can require `TELEGRAM_WEBHOOK_SECRET`.

## Setup
1. Install Node.js and dependencies: `npm install`.
2. Create a D1 database named `ai-bot-preview` and an R2 bucket named `ai-bot-preview-videos`.
3. Replace `REPLACE_AFTER_D1_CREATE` in `wrangler.jsonc` with the D1 database ID.
4. Apply schema: `npx wrangler d1 migrations apply ai-bot-preview --remote`.
5. Add secrets: `npx wrangler secret put BOT_TOKEN`, `GEMINI_API_KEY`, `ADMIN_TOKEN`, and `TELEGRAM_WEBHOOK_SECRET`.
6. Set `PUBLIC_BASE_URL` to the Worker Preview URL and configure the Telegram webhook with that URL plus the secret token. If unset, watch links use the webhook request origin.
7. Run `npm run dev` locally, then `npm run typecheck` and `npm test`. Deploy only to the preview target after account resources are configured.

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

## Current limitations
- Telegram Bot API file download is limited by Telegram's hosted Bot API; large files need a separately operated Local Bot API Server or another upload path.
- This is an initial Preview foundation. Validate secrets, webhook delivery, video limits, authorization and R2/D1 bindings before Production.
