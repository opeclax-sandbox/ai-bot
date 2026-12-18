const PROVIDER_IDS = [
  { id: "apiyutu", name: "apiyutu.com" },
  { id: "lbapi9", name: "lbapi9.com" },
  { id: "slapibf", name: "slapibf" },
];

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  },
});
const split = (value, separator) => String(value || "").split(separator).map(x => x.trim()).filter(Boolean);

export function rightsRecordEligible(row, now = Date.now()) {
  if (!row || row.rights_status !== "approved") return false;
  if (!String(row.rights_holder || "").trim()) return false;
  if (!String(row.license_reference || "").trim()) return false;
  if (!/^https:\/\//i.test(String(row.rights_evidence_url || ""))) return false;
  if (Number(row.performer_age_verified) !== 1) return false;
  if (Number(row.performer_consent_verified) !== 1) return false;
  if (!String(row.approved_by || "").trim() || !row.approved_at) return false;
  const expiry = Date.parse(row.rights_expires_at || "");
  return Number.isFinite(expiry) && expiry > now;
}

const riskyTitle = value => /强奸|诱奸|轮奸|迷奸|被迫|强迫|偷拍|偷录|隐秘拍摄|未成年|幼女|儿童|萝莉|乱伦|incest|rape|forced|non[- ]?consensual|hidden camera|secretly recorded|underage|minor/i.test(String(value || ""));

function parsePlayback(detail) {
  const names = split(detail.vod_play_from, "$$$");
  const groups = split(detail.vod_play_url, "$$$");
  return groups.map((group, groupIndex) => {
    const episodes = split(group, "#").map((entry, index) => {
      const separator = entry.lastIndexOf("$");
      if (separator < 0) return null;
      const url = entry.slice(separator + 1).trim();
      if (!/^https:\/\//i.test(url)) return null;
      const name = entry.slice(0, separator).trim() || "Episode " + (index + 1);
      return {
        name,
        url,
        type: /\.m3u8(?:$|\?)/i.test(url) ? "hls" : /\.mp4(?:$|\?)/i.test(url) ? "mp4" : /\.mpd(?:$|\?)/i.test(url) ? "dash" : "auto",
      };
    }).filter(Boolean);
    return episodes.length ? { label: names[groupIndex] || "Line " + (groupIndex + 1), type: episodes[0].type, episodes } : null;
  }).filter(Boolean);
}

async function loadProviders(env) {
  if (!env.DB) throw new Error("D1 binding DB is not configured");
  const result = await env.DB.prepare(
    "SELECT provider_id, display_name, base_url, enabled, endpoint_verified FROM hcclip_provider_registry ORDER BY provider_id"
  ).all();
  const rows = result.results || [];
  return PROVIDER_IDS.map(def => {
    const row = rows.find(item => item.provider_id === def.id);
    return row || {
      provider_id: def.id,
      display_name: def.name,
      base_url: null,
      enabled: 0,
      endpoint_verified: 0,
    };
  });
}

async function getRightsRecord(env, providerId, videoId) {
  return env.DB.prepare(
    "SELECT provider_id, provider_video_id, canonical_asset_id, rights_status, rights_holder, license_reference, rights_evidence_url, performer_age_verified, performer_consent_verified, rights_expires_at, approved_by, approved_at FROM hcclip_item_rights WHERE provider_id = ? AND provider_video_id = ?"
  ).bind(providerId, String(videoId)).first();
}

function providerIsReady(provider) {
  return Number(provider?.enabled) === 1 &&
    Number(provider?.endpoint_verified) === 1 &&
    /^https:\/\//i.test(String(provider?.base_url || ""));
}

async function fetchJson(url) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, {
        headers: { accept: "application/json", "user-agent": "HGXXX-Preview/1.0 (+MacCMS adapter)" },
        signal: controller.signal,
        redirect: "manual",
      });
      if (!response.ok) throw new Error("Provider HTTP " + response.status);
      const data = await response.json();
      if (Number(data.code) !== 1) throw new Error("Provider API code " + data.code);
      return data;
    } catch (error) {
      lastError = error;
      if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 500));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError || new Error("Provider unavailable");
}

function resolvePoster(raw, baseUrl) {
  if (!raw) return null;
  const value = String(raw).trim().replace(/^mac:/, "");
  if (!value) return null;
  try {
    const url = value.startsWith("//") ? new URL("https:" + value) :
      /^https:\/\//i.test(value) ? new URL(value) :
      new URL(value.startsWith("/") ? value : "/" + value, new URL(baseUrl).origin);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function mapItem(item, provider) {
  const restricted = riskyTitle(item.vod_name) || riskyTitle(item.type_name);
  return {
    id: provider.provider_id + ":" + item.vod_id,
    sourceId: String(item.vod_id),
    providerId: provider.provider_id,
    title: restricted ? "Nội dung cần rà soát" : (item.vod_name || "Untitled"),
    category: restricted ? "Đang rà soát" : (item.type_name || "Uncategorized"),
    categoryId: String(item.type_id || ""),
    poster_url: null,
    year: restricted ? "" : (item.vod_year || ""),
    area: restricted ? "" : (item.vod_area || ""),
    remarks: restricted ? "" : (item.vod_remarks || ""),
    updatedAt: item.vod_time || "",
    restricted_metadata: restricted,
    rightsStatus: "pending_review",
    playbackAvailable: false,
  };
}

export async function onRequest({ request, env }) {
  if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  const url = new URL(request.url);
  const action = url.searchParams.get("action") || "providers";

  let providers;
  try {
    providers = await loadProviders(env);
  } catch (error) {
    return json({ error: "rights_registry_unavailable", message: String(error.message || error) }, 503);
  }

  if (action === "providers") {
    return json({
      providers: providers.map(provider => ({
        id: provider.provider_id,
        name: provider.display_name,
        enabled: providerIsReady(provider),
        endpointVerified: Number(provider.endpoint_verified) === 1,
      })),
      configured: providers.some(providerIsReady),
      playbackDefault: "locked",
    });
  }

  const providerId = url.searchParams.get("provider");
  const provider = providers.find(item => item.provider_id === providerId);
  if (!provider) return json({ error: "unknown_provider" }, 404);
  if (!providerIsReady(provider)) return json({ error: "provider_disabled_or_endpoint_unverified" }, 423);

  try {
    if (action === "categories") {
      const data = await fetchJson(provider.base_url + "?ac=list");
      const classes = data.class || [];
      return json({
        provider: provider.provider_id,
        categories: classes.filter(item => !classes.some(child => String(child.type_pid) === String(item.type_id)))
          .map(item => ({ id: String(item.type_id), name: item.type_name, parentId: String(item.type_pid || "") })),
      });
    }

    if (action === "list" || action === "search") {
      const query = new URLSearchParams({
        ac: "videolist",
        pg: String(Math.max(1, Number(url.searchParams.get("page") || 1))),
        pagesize: "20",
      });
      if (url.searchParams.get("category")) query.set("t", url.searchParams.get("category"));
      if (url.searchParams.get("q")) query.set("wd", url.searchParams.get("q"));
      const data = await fetchJson(provider.base_url + "?" + query);
      const items = await Promise.all((data.list || []).map(async item => {
        const mapped = mapItem(item, provider);
        if (!mapped.restricted_metadata) {
          const record = await getRightsRecord(env, provider.provider_id, item.vod_id);
          const approved = rightsRecordEligible(record);
          mapped.rightsStatus = approved ? "approved" : (record?.rights_status || "pending_review");
          mapped.playbackAvailable = approved;
          if (approved) mapped.poster_url = resolvePoster(item.vod_pic, provider.base_url);
        }
        return mapped;
      }));
      return json({
        provider: provider.provider_id,
        page: Number(data.page || 1),
        pageCount: Number(data.pagecount || 1),
        total: Number(data.total || 0),
        limit: Number(data.limit || 20),
        items,
      });
    }

    if (action === "detail") {
      const videoId = url.searchParams.get("id");
      if (!/^\d+$/.test(videoId || "")) return json({ error: "invalid_video_id" }, 400);
      const data = await fetchJson(provider.base_url + "?ac=detail&ids=" + encodeURIComponent(videoId));
      const item = (data.list || [])[0];
      if (!item) return json({ error: "not_found" }, 404);
      const mapped = mapItem(item, provider);
      const record = mapped.restricted_metadata ? null : await getRightsRecord(env, provider.provider_id, videoId);
      const approved = rightsRecordEligible(record);
      if (!approved) {
        return json({
          item: mapped,
          description: "",
          sources: [],
          episodes: [],
          playbackEnabled: false,
          rightsStatus: record?.rights_status || "pending_review",
          reason: mapped.restricted_metadata ? "safety_review_required" : "item_rights_not_approved",
        });
      }
      mapped.rightsStatus = "approved";
      mapped.playbackAvailable = true;
      mapped.poster_url = resolvePoster(item.vod_pic, provider.base_url);
      const sources = parsePlayback(item);
      return json({
        item: mapped,
        description: item.vod_content || item.vod_blurb || "",
        sources,
        episodes: sources,
        playbackEnabled: sources.length > 0,
        rightsStatus: "approved",
      });
    }

    if (action === "failover") {
      const videoId = url.searchParams.get("id");
      if (!/^\d+$/.test(videoId || "")) return json({ error: "exact_video_id_required" }, 400);
      const current = await getRightsRecord(env, provider.provider_id, videoId);
      if (!rightsRecordEligible(current) || !current.canonical_asset_id) {
        return json({ error: "approved_canonical_asset_mapping_required" }, 403);
      }
      const matches = await env.DB.prepare(
        "SELECT r.provider_id, r.provider_video_id, p.display_name, p.base_url, p.enabled, p.endpoint_verified FROM hcclip_item_rights r JOIN hcclip_provider_registry p ON p.provider_id = r.provider_id WHERE r.canonical_asset_id = ? AND r.provider_id <> ? AND r.rights_status = 'approved' AND r.rights_holder <> '' AND r.license_reference <> '' AND r.rights_evidence_url LIKE 'https://%' AND r.performer_age_verified = 1 AND r.performer_consent_verified = 1 AND julianday(r.rights_expires_at) > julianday('now') AND r.approved_by <> '' AND r.approved_at IS NOT NULL AND p.enabled = 1 AND p.endpoint_verified = 1"
      ).bind(current.canonical_asset_id, provider.provider_id).all();
      for (const match of matches.results || []) {
        if (!providerIsReady({ ...match, provider_id: match.provider_id })) continue;
        const detail = await fetchJson(match.base_url + "?ac=detail&ids=" + encodeURIComponent(match.provider_video_id));
        const item = (detail.list || [])[0];
        if (!item || riskyTitle(item.vod_name)) continue;
        const record = await getRightsRecord(env, match.provider_id, match.provider_video_id);
        if (!rightsRecordEligible(record)) continue;
        const sources = parsePlayback(item);
        if (sources.length) return json({ provider: match.provider_id, name: match.display_name, sources });
      }
      return json({ error: "no_approved_exact_asset_fallback" }, 404);
    }

    if (action === "health") {
      const data = await fetchJson(provider.base_url + "?ac=list");
      return json({ ok: true, provider: provider.provider_id, categories: (data.class || []).length });
    }

    return json({ error: "unknown_action" }, 400);
  } catch (error) {
    return json({ error: "provider_unavailable", provider: provider.provider_id, message: String(error.message || error) }, 502);
  }
}
