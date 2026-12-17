# HGXXX Preview

## Current branch and deployment scope

- Repository: `opeclax-sandbox/ai-bot`
- Preview branch: `feat/hgxxx-multisource-preview`
- Cloudflare Pages project: `hgxxx-preview`
- Production branch remains `main`; production deployments are disabled.
- Mobile-first catalog; Live TV remains separate from film/video entries.

## MacCMS adapter

The Pages Function at `/api/maccms` supports provider discovery, category discovery, paginated listing/search, detail lookup and health checks. Configure providers using the Pages Preview environment variable `MACCMS_PROVIDERS`, a JSON array:

```json
[
  {
    "id": "provider-id",
    "name": "Provider name",
    "baseUrl": "https://provider.example/api.php/provide/vod/",
    "enabled": true,
    "rightsVerified": false
  }
]
```

Providers are not enabled by default. A provider can supply public metadata when enabled. Playback URLs are returned only when `rightsVerified` is explicitly true. This is a distribution-rights gate, not an API-health check. Do not set it based solely on an API response.

### API actions

- `GET /api/maccms?action=providers`
- `GET /api/maccms?action=categories&provider=<id>`
- `GET /api/maccms?action=list&provider=<id>&page=1&category=<type_id>&q=<keyword>`
- `GET /api/maccms?action=detail&provider=<id>&id=<vod_id>`
- `GET /api/maccms?action=health&provider=<id>`

### MacCMS protocol notes

- `ac=list` is used for category discovery.
- Full paginated video listings use `ac=videolist` because MacCMS Provide returns playback fields on `videolist` and `detail`; `ac=list` is the compact category/list response.
- Detail lookup uses `ac=detail&ids=<vod_id>`.
- The parser splits play groups on `$$$`, episodes on `#`, and splits episode label/URL at the last `$`.
- Requests use JSON Accept, a descriptive User-Agent, a 15-second timeout and one retry after 500ms.
- Provider IDs are namespaced: `<provider-id>:<vod_id>`. Do not merge category IDs between providers.
- Video segments are not proxied; the browser player requests authorized HLS/MP4/DASH URLs directly.
- HLS uses native playback where supported and hls.js otherwise. DASH uses dash.js. Playback failure advances to the next configured line; each attempt has a 12-second startup timeout.

## Catalog and Live TV

- The original static catalog contains 560 records. It currently has no poster URLs and no playback sources.
- The current Live TV metadata file contains 177 channel names/groups; it does not include stream URLs.
- Browser-added source URLs and M3U imports remain local to that browser unless a persistent backend is configured.
- Pagination is 40 cards per page for the local catalog; provider pagination follows the provider response.

## Preview acceptance checklist

1. Configure only providers whose metadata and media you are authorized to publish.
2. Verify provider health and categories through `/api/maccms`.
3. Check page 1, page 2, category filtering, search, poster fallback and detail parsing.
4. Verify an authorized HLS and MP4 stream in Safari on a physical iPhone; confirm `readyState >= 2` and `videoWidth > 0`.
5. Verify line switching and automatic fallback with a deliberately unavailable test URL.
6. Verify all 177 Live TV entries remain in their own tab.
7. Keep Production deployments disabled until these checks pass.

## Current limitations

- The three provider URLs previously supplied are historical inputs and are disabled by default; their present availability has not been confirmed.
- No poster or playable URL can be synthesized from the 560 static records.
- Rights status must be verified independently for each provider/content set before exposing playback.
- Safari-on-iPhone playback cannot be certified from a remote deployment check; it requires a real-device test.
