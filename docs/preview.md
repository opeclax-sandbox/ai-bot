# HGXXX Preview

## Deployment

- Repository: `opeclax-sandbox/ai-bot`
- Branch: `feat/hgxxx-multisource-preview`
- Cloudflare Pages project: `hgxxx-preview`
- Production branch: `main`; production deployments remain disabled.
- Preview Pages Functions are enabled.

## Public catalog

- The local catalog contains 560 records.
- 130 records are masked as `Nội dung chờ rà soát` because their metadata contains indicators requiring safety review; those records have no poster, description or playback sources.
- The remaining 430 records are displayed with their existing title and category metadata.
- The local 560-record file currently contains no poster URLs and no playable source URLs.
- The interface displays 40 local cards at a time and supports search/category filtering. Provider pages follow the provider's own page count and page size.

## Live TV

- Live TV remains a separate tab.
- The static file contains 177 channel names and groups.
- The static file does not contain channel stream URLs; M3U import remains browser-local.

## MacCMS adapter

The Pages Function `/api/maccms` supports provider discovery, category discovery, paginated listing/search, detail lookup, health checks and cross-provider playback fallback.

Configure providers using the Pages Preview environment variable `MACCMS_PROVIDERS` (JSON array). Provider playback is disabled unless `rightsVerified: true` is explicitly set for that provider. An API returning playable URLs does not establish distribution rights.

### Current provider checks (2026-12-17)

| Provider | API health | Reported categories | Reported total | Playback |
|---|---:|---:|---:|---|
| `souavzy.vip` | Failed: HTML response, not JSON | — | — | Disabled |
| `apiyutu.com` | Passed | 25 | 232,140 | Blocked pending rights verification |
| `lbapi9.com` | Passed | 17 | 343,680 | Blocked pending rights verification |

The two working providers returned a page of 20 records each; poster metadata was present on 19/20 and 20/20 records respectively in the checked pages. Counts are provider-reported totals, not a deduplicated HGXXX total. The provider URLs were supplied as project inputs; current health was checked through the deployed Preview adapter.

### API actions

- `GET /api/maccms?action=providers`
- `GET /api/maccms?action=categories&provider=<id>`
- `GET /api/maccms?action=list&provider=<id>&page=1&category=<type_id>&q=<keyword>`
- `GET /api/maccms?action=detail&provider=<id>&id=<vod_id>`
- `GET /api/maccms?action=health&provider=<id>`
- `GET /api/maccms?action=failover&provider=<id>&title=<title>`

### Protocol notes

- `ac=list` is used for category discovery.
- Full paginated video listings use `ac=videolist`; MacCMS Provide's compact `ac=list` response does not contain all playback fields.
- Detail lookup uses `ac=detail&ids=<vod_id>`.
- Playback parsing splits `vod_play_from` source names on commas (as MacCMS Provide JSON emits them), splits `vod_play_url` source groups on `$# HGXXX Preview

## Deployment

- Repository: `opeclax-sandbox/ai-bot`
- Branch: `feat/hgxxx-multisource-preview`
- Cloudflare Pages project: `hgxxx-preview`
- Production branch: `main`; production deployments remain disabled.
- Preview Pages Functions are enabled.

## Public catalog

- The local catalog contains 560 records.
- 130 records are masked as `Nội dung chờ rà soát` because their metadata contains indicators requiring safety review; those records have no poster, description or playback sources.
- The remaining 430 records are displayed with their existing title and category metadata.
- The local 560-record file currently contains no poster URLs and no playable source URLs.
- The interface displays 40 local cards at a time and supports search/category filtering. Provider pages follow the provider's own page count and page size.

## Live TV

- Live TV remains a separate tab.
- The static file contains 177 channel names and groups.
- The static file does not contain channel stream URLs; M3U import remains browser-local.

## MacCMS adapter

The Pages Function `/api/maccms` supports provider discovery, category discovery, paginated listing/search, detail lookup, health checks and cross-provider playback fallback.

Configure providers using the Pages Preview environment variable `MACCMS_PROVIDERS` (JSON array). Provider playback is disabled unless `rightsVerified: true` is explicitly set for that provider. An API returning playable URLs does not establish distribution rights.

### Current provider checks (2026-12-17)

| Provider | API health | Reported categories | Reported total | Playback |
|---|---:|---:|---:|---|
| `souavzy.vip` | Failed: HTML response, not JSON | — | — | Disabled |
| `apiyutu.com` | Passed | 25 | 232,140 | Blocked pending rights verification |
| `lbapi9.com` | Passed | 17 | 343,680 | Blocked pending rights verification |

The two working providers returned a page of 20 records each; poster metadata was present on 19/20 and 20/20 records respectively in the checked pages. Counts are provider-reported totals, not a deduplicated HGXXX total. The provider URLs were supplied as project inputs; current health was checked through the deployed Preview adapter.

### API actions

- `GET /api/maccms?action=providers`
- `GET /api/maccms?action=categories&provider=<id>`
- `GET /api/maccms?action=list&provider=<id>&page=1&category=<type_id>&q=<keyword>`
- `GET /api/maccms?action=detail&provider=<id>&id=<vod_id>`
- `GET /api/maccms?action=health&provider=<id>`
- `GET /api/maccms?action=failover&provider=<id>&title=<title>`

### Protocol notes

- `ac=list` is used for category discovery.
- Full paginated video listings use `ac=videolist`; MacCMS Provide's compact `ac=list` response does not contain all playback fields.
- Detail lookup uses `ac=detail&ids=<vod_id>`.
- , splits episodes on `#`, and splits each episode label/URL at the last `# HGXXX Preview

## Deployment

- Repository: `opeclax-sandbox/ai-bot`
- Branch: `feat/hgxxx-multisource-preview`
- Cloudflare Pages project: `hgxxx-preview`
- Production branch: `main`; production deployments remain disabled.
- Preview Pages Functions are enabled.

## Public catalog

- The local catalog contains 560 records.
- 130 records are masked as `Nội dung chờ rà soát` because their metadata contains indicators requiring safety review; those records have no poster, description or playback sources.
- The remaining 430 records are displayed with their existing title and category metadata.
- The local 560-record file currently contains no poster URLs and no playable source URLs.
- The interface displays 40 local cards at a time and supports search/category filtering. Provider pages follow the provider's own page count and page size.

## Live TV

- Live TV remains a separate tab.
- The static file contains 177 channel names and groups.
- The static file does not contain channel stream URLs; M3U import remains browser-local.

## MacCMS adapter

The Pages Function `/api/maccms` supports provider discovery, category discovery, paginated listing/search, detail lookup, health checks and cross-provider playback fallback.

Configure providers using the Pages Preview environment variable `MACCMS_PROVIDERS` (JSON array). Provider playback is disabled unless `rightsVerified: true` is explicitly set for that provider. An API returning playable URLs does not establish distribution rights.

### Current provider checks (2026-12-17)

| Provider | API health | Reported categories | Reported total | Playback |
|---|---:|---:|---:|---|
| `souavzy.vip` | Failed: HTML response, not JSON | — | — | Disabled |
| `apiyutu.com` | Passed | 25 | 232,140 | Blocked pending rights verification |
| `lbapi9.com` | Passed | 17 | 343,680 | Blocked pending rights verification |

The two working providers returned a page of 20 records each; poster metadata was present on 19/20 and 20/20 records respectively in the checked pages. Counts are provider-reported totals, not a deduplicated HGXXX total. The provider URLs were supplied as project inputs; current health was checked through the deployed Preview adapter.

### API actions

- `GET /api/maccms?action=providers`
- `GET /api/maccms?action=categories&provider=<id>`
- `GET /api/maccms?action=list&provider=<id>&page=1&category=<type_id>&q=<keyword>`
- `GET /api/maccms?action=detail&provider=<id>&id=<vod_id>`
- `GET /api/maccms?action=health&provider=<id>`
- `GET /api/maccms?action=failover&provider=<id>&title=<title>`

### Protocol notes

- `ac=list` is used for category discovery.
- Full paginated video listings use `ac=videolist`; MacCMS Provide's compact `ac=list` response does not contain all playback fields.
- Detail lookup uses `ac=detail&ids=<vod_id>`.
- .
- Requests use JSON Accept, a descriptive User-Agent, a 15-second timeout and one retry after 500ms.
- IDs are namespaced as `<provider-id>:<vod_id>`; category IDs are never mixed across providers.
- HLS/MP4/DASH media is requested directly by the browser; the Worker does not proxy video segments.
- HLS uses native playback where supported and hls.js otherwise. DASH uses dash.js. Failed lines advance to the next candidate; verified providers can be searched for a matching-title fallback.
- Titles with indicators of coercion, rape, hidden recording, minors or related safety concerns are masked and their playback URLs are withheld.

## Preview validation still required

1. Open the deployed Preview on a physical iPhone using Safari.
2. Test one authorized HLS stream and one authorized MP4 stream after the relevant provider's distribution rights are verified.
3. Confirm `video.readyState >= 2` and `video.videoWidth > 0`.
4. Test episode switching, line switching and automatic fallback with a deliberately unavailable test URL.
5. Verify category filtering, search, next-page loading, poster fallback and all 177 Live TV entries.
6. Keep Production deployments disabled until these checks pass.

## Known limitations

- The static 560-record catalog has no playable URLs or poster images; those fields must come from a provider that is authorized to distribute the material.
- Provider API availability and metadata coverage do not prove rights to publish or stream the videos.
- Safari-on-iPhone playback cannot be certified by a remote deployment check; it requires a real-device test.
- Browser-added manual sources and M3U imports are still local to that browser, not shared across users.
