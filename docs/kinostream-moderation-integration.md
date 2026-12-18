# KinoStream moderation integration — Preview plan

## Scope

This document defines the safe integration boundary between KinoStream and the `ai-bot` Cloudflare Worker. It does not apply a database migration, change any existing record, publish media, enable Telegram, or deploy a Worker.

## Source of truth

- D1 binding: `DB` in the `ai-bot-preview` Worker configuration.
- Existing `videos` and `logs` tables remain in place.
- R2 binding: `VIDEOS`; object keys and stored media remain unchanged.
- KinoStream is a client of the authenticated admin API. Browser `localStorage` must not be treated as shared moderation storage.

## Moderation contract to implement

1. Add an additive D1 migration for a constrained moderation state: `pending`, `approved`, or `rejected`.
2. Preserve visibility of all existing rows during migration; do not silently revoke existing playback access.
3. New incoming Telegram items and newly submitted external links must enter `pending`.
4. Add authenticated, single-item moderation endpoints. Each request must validate the bearer `ADMIN_TOKEN`, validate the requested state, and update only the selected video row.
5. Do not add a bulk-approve endpoint. Do not automatically approve imports.
6. Public catalog and watch routes must not expose newly pending or rejected items. Existing approved records retain their current playback behavior.
7. Admin list responses may include moderation state and pagination metadata, but must not return secrets.
8. Deletion remains a separate explicit action; moderation state changes must never delete D1 rows or R2 objects.

## Proposed API shape

- `GET /api/admin/videos?status=pending&limit=50&offset=0`
- `PATCH /api/admin/videos/:id/status` with JSON body `{"status":"approved"}` or `{"status":"rejected"}`
- `GET /api/catalog` remains authenticated and returns only approved records for public-catalog integration.
- Existing `GET /api/admin/overview` remains backward compatible while adding safe status counts.

The final implementation must include tests for unauthorized requests, invalid states, missing IDs, single-row updates, pagination bounds, pending/rejected public visibility, and preservation of existing approved playback.

## KinoStream client requirements

- Replace browser-local moderation state with the authenticated API.
- Do not persist the admin token in `localStorage`; use a short-lived session mechanism or an explicitly configured protected Preview access layer.
- Keep imported candidates pending until a human approves each individual item.
- Show API/network errors without pretending an action succeeded.
- Preserve the existing mobile-first black UI and square, thin-border controls.

## Preview acceptance gates

- SQL migration is reviewed and tested against a disposable D1 database before any shared database is changed.
- `npm run build`, `npm run typecheck`, and `npm test` pass.
- Preview-only smoke tests cover health, authenticated admin list, pending visibility, approve/reject, and playback authorization.
- No Production deployment, DNS change, Telegram activation, or bulk state transition is allowed in this phase.
