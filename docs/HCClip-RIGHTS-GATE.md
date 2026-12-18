# HCClip provider and item-level rights gate

This migration and API are intentionally fail-closed. They do not approve, publish, or enable any of the 560 imported records.

## Providers

The registry is seeded with the three provider IDs present in the HCClip catalog: `apiyutu`, `lbapi9`, and `slapibf`. Every row starts with `enabled=0` and `endpoint_verified=0`. No endpoint URL is guessed. Configure a verified HTTPS MacCMS endpoint in D1 only after confirming the provider contract and authorization.

A provider is usable only when both flags are 1 and its base URL is HTTPS.

## Item-level approval

Playback is returned only when an exact `(provider_id, provider_video_id)` record has:
- `rights_status='approved'`;
- a non-empty rights holder and license reference;
- an HTTPS evidence URL;
- performer age and consent checks both set to 1;
- a future rights expiry;
- reviewer identity and approval timestamp.

No approval row means no playback URL. A provider-level flag cannot override item-level approval.

## Exact failover

Failover no longer searches by title. It requires an approved `canonical_asset_id` mapping and a separately approved item record at the alternate provider. No fuzzy title match is accepted.

## Preview setup

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:5668e3115b27c273242997a14c6f4df22092a8eb7cd00d17ade6ccea9ed9b4dd -->

1. Confirm that `RIGHTS_DB` in `wrangler.jsonc` points to the dedicated `ai-bot-preview` D1 database. The bot uses a separate `DB` binding for videos and logs.
2. Apply the migrations in `migrations/rights` to `RIGHTS_DB`.

<!-- /coderabbit-ai-generated:v1 -->
3. Configure provider endpoints only after independent endpoint and rights checks.
4. Keep provider rows disabled until endpoint verification is complete.
5. Add item approval records only after documentary evidence is reviewed.

The migration deliberately contains no approved item rows and does not change publication status for any catalog record.
