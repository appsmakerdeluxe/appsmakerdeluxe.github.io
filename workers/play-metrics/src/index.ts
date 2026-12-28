import { aggregateAds, aggregatePlay, totalsByCurrency, readReportZip, boundedRead, parseSocialSnapshot, parseAdMobSnapshot } from './commerce.mjs';
import { decodeCsv, scanGcsObjects, scanInstallHistory, unknownInstallStats, parseCountrySummary, createInstallBudget, boundedResponseBytes, INSTALL_LIMITS, InstallBudgetExceeded } from './install-metrics.mjs';
export interface Env {
  GOOGLE_SERVICE_ACCOUNT_JSON?: string;
  PLAY_GCS_BUCKET?: string;
  ADMOB_PUBLISHER_ID?: string;
  ADMOB_CLIENT_ID?: string;
  ADMOB_CLIENT_SECRET?: string;
  ADMOB_REFRESH_TOKEN?: string;
  AI_API_KEY?: string;
  METRICS_KV?: KVNamespace;
}

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

const ALLOWED_ORIGINS = new Set([
  "https://appsmakerdeluxe.github.io",
  "http://localhost:3000",
  "http://localhost:5173",
  "http://127.0.0.1:3000",
]);

const ALLOWED_EMAIL = "appsmakerdeluxe@gmail.com";
const OAUTH_CLIENT_ID = "696196275424-2ic2k0gj73fihss647si3n344lp1eun6.apps.googleusercontent.com";

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("Origin") || "";
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : "https://appsmakerdeluxe.github.io";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Cache-Control": "no-store",
  };
}

let cachedGoogleToken: { token: string; expiresAt: number } | null = null;
const verifiedUserCache = new Map<string, number>();

async function verifyGoogleUser(request: Request): Promise<boolean> {
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return false;
  const idToken = auth.slice(7).trim();
  if (!idToken || idToken.length > 16384) return false;

  const now = Date.now();
  const cachedExp = verifiedUserCache.get(idToken);
  if (cachedExp && cachedExp > now) return true;
  if (cachedExp) verifiedUserCache.delete(idToken);

  try {
    const res = await fetch("https://oauth2.googleapis.com/tokeninfo", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ id_token: idToken }),
    });
    if (!res.ok) return false;
    const info = (await res.json()) as {
      aud?: string; email?: string; email_verified?: string | boolean;
      iss?: string; exp?: string | number;
    };
    const seconds = typeof info.exp === "number" || (typeof info.exp === "string" && /^\d+$/.test(info.exp)) ? Number(info.exp) : NaN;
    const expiresAt = seconds * 1000;
    const checkedAt = Date.now();
    const ok =
      info.aud === OAUTH_CLIENT_ID &&
      info.email === ALLOWED_EMAIL &&
      (info.email_verified === true || info.email_verified === "true") &&
      (info.iss === "accounts.google.com" || info.iss === "https://accounts.google.com") &&
      Number.isSafeInteger(expiresAt) && expiresAt > checkedAt;
    if (ok) {
      // Never retain trust past the signed ID token's expiration.
      if (verifiedUserCache.size >= 32) {
        const oldest = verifiedUserCache.keys().next().value;
        if (oldest !== undefined) verifiedUserCache.delete(oldest);
      }
      verifiedUserCache.set(idToken, Math.min(expiresAt, checkedAt + 60 * 1000));
    }
    return ok;
  } catch {
    return false;
  }
}

function jsonResponse(data: unknown, request: Request, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders(request),
    },
  });
}

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function getGoogleAccessToken(sa: ServiceAccountKey): Promise<string> {
  if (cachedGoogleToken && cachedGoogleToken.expiresAt > Date.now()) {
    return cachedGoogleToken.token;
  }
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: [
        "https://www.googleapis.com/auth/devstorage.read_only",
        "https://www.googleapis.com/auth/androidpublisher",
        "https://www.googleapis.com/auth/playdeveloperreporting",
      ].join(" "),
      aud: sa.token_uri || "https://oauth2.googleapis.com/token",
      exp: now + 3600,
      iat: now,
    })
  );

  const signingInput = `${header}.${payload}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(signingInput)
  );
  const jwt = `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;

  const tokenRes = await fetch(sa.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });

  if (!tokenRes.ok) {
    throw new Error(`OAuth token error: ${tokenRes.status}`);
  }
  const tokenData = (await tokenRes.json()) as { access_token: string };
  cachedGoogleToken = {
    token: tokenData.access_token,
    expiresAt: Date.now() + 50 * 60 * 1000,
  };
  return tokenData.access_token;
}

type InstallBudget = ReturnType<typeof createInstallBudget>;
function installCacheKey(bucket: string, kind: string, scope: string) {
  return new Request("https://play-metrics-cache.internal/v3/" + kind + "?bucket=" + encodeURIComponent(bucket) + "&scope=" + encodeURIComponent(scope));
}
async function readInstallCache(key: Request, budget: InstallBudget): Promise<any> {
  budget.cacheOp();
  try {
    const response = await caches.default.match(key);
    if (!response) return {};
    const size = Number(response.headers.get("content-length") || "0");
    if (size > INSTALL_LIMITS.cacheBytes) throw new InstallBudgetExceeded("cache size");
    const text = await response.text();
    budget.cacheBytes(new TextEncoder().encode(text).length);
    return JSON.parse(text);
  } catch (e) { if (e instanceof InstallBudgetExceeded) throw e; return {}; }
}
async function writeInstallCache(key: Request, data: unknown, age: number, budget: InstallBudget) {
  try {
    const json = JSON.stringify(data);
    budget.cacheOp(); budget.cacheBytes(new TextEncoder().encode(json).length);
    await caches.default.put(key, new Response(json, {
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=" + age },
    }));
    return true;
  } catch { return false; }
}
async function readInstallGcs(token: string, url: string, kind: "page" | "csv", budget: InstallBudget) {
  if (kind === "csv") budget.take("csv");
  const remaining = budget.remainingMs();
  if (remaining <= 0) throw new InstallBudgetExceeded("request deadline");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(remaining, 4000));
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Authorization: "Bearer " + token } });
    if (!res.ok) throw new Error("Install report HTTP " + res.status);
    return await boundedResponseBytes(res, kind === "page" ? INSTALL_LIMITS.listingBytes : INSTALL_LIMITS.csvBytes, budget);
  } finally { clearTimeout(timer); }
}
async function listInstallObjects(token: string, bucket: string, prefix: string, budget: InstallBudget, global = false) {
  const key = installCacheKey(bucket, "listing", prefix);
  let state;
  try { state = await readInstallCache(key, budget); }
  catch { return { objects: [], state: {}, complete: false, reason: "listing_cache_budget" }; }
  const result = await scanGcsObjects({
    state, budget,
    keep: (name: string) => global ? name.endsWith("_overview.csv") :
      name.startsWith(prefix) && /^\d{6}_(overview|country)\.csv$/.test(name.slice(prefix.length)),
    fetchPage: async (pageToken: string, pageSize: number) => {
      const query = new URLSearchParams({ prefix, maxResults: String(pageSize), fields: "nextPageToken,items(name,generation,size)" });
      if (pageToken) query.set("pageToken", pageToken);
      const buffer = await readInstallGcs(token, "https://storage.googleapis.com/storage/v1/b/" + encodeURIComponent(bucket) + "/o?" + query, "page", budget);
      const text = new TextDecoder().decode(buffer);
      budget.parse(text.length);
      return JSON.parse(text);
    },
  });
  const persisted = result.cached || await writeInstallCache(key, result.state, 86400, budget);
  return persisted ? result : { ...result, complete: false, reason: "listing_cache_unavailable" };
}
async function fetchInstallStatsFromGcs(token: string, bucket: string, packageName: string, budget: InstallBudget, listing: Awaited<ReturnType<typeof listInstallObjects>>, readBudget = 2) {
  try {
    const historyKey = installCacheKey(bucket, "install-history", packageName);
    const state = await readInstallCache(historyKey, budget);
    const result = await scanInstallHistory({
      objects: listing.objects, expectedPackage: packageName, state, readBudget, budget,
      listingComplete: listing.complete, listingReason: listing.reason,
      fetchReport: async (name: string) => decodeCsv(await readInstallGcs(token,
        "https://storage.googleapis.com/storage/v1/b/" + encodeURIComponent(bucket) + "/o/" + encodeURIComponent(name) + "?alt=media", "csv", budget)),
    });
    const persisted = !listing.complete || await writeInstallCache(historyKey, result.state, 86400, budget);
    if (!persisted && !result.metrics.installCoverage.complete)
      result.metrics.installCoverage.reason = "history_cache_unavailable";
    return result.metrics;
  } catch {
    return unknownInstallStats();
  }
}

async function queryVitalMetric(
  token: string,
  packageName: string,
  metricSet: "crashRateMetricSet" | "anrRateMetricSet",
  metricName: "crashRate" | "anrRate"
): Promise<number | null> {
  const end = new Date(Date.now() - 2 * 86400 * 1000);
  const start = new Date(end.getTime() - 14 * 86400 * 1000);
  const body = JSON.stringify({
    timelineSpec: {
      aggregationPeriod: "DAILY",
      startTime: { year: start.getUTCFullYear(), month: start.getUTCMonth() + 1, day: start.getUTCDate() },
      endTime: { year: end.getUTCFullYear(), month: end.getUTCMonth() + 1, day: end.getUTCDate() },
    },
    metrics: [metricName],
  });

  const res = await fetch(
    `https://playdeveloperreporting.googleapis.com/v1beta1/apps/${encodeURIComponent(packageName)}/${metricSet}:query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body,
    }
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { rows?: Array<{ metrics?: Array<{ decimalValue?: { value?: string } }> }> };
  const rows = data.rows || [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const val = rows[i]?.metrics?.[0]?.decimalValue?.value;
    if (val !== undefined) return Number(val);
  }
  return null;
}

async function fetchVitals(
  token: string,
  packageName: string
): Promise<{ crashRate: number | null; anrRate: number | null }> {
  const [crashRate, anrRate] = await Promise.all([
    queryVitalMetric(token, packageName, "crashRateMetricSet", "crashRate"),
    queryVitalMetric(token, packageName, "anrRateMetricSet", "anrRate"),
  ]);
  return { crashRate, anrRate };
}

async function fetchReviewsSummary(
  token: string,
  packageName: string
): Promise<{ avgRating: number | null; reviewCount: number }> {
  const res = await fetch(
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/reviews?maxResults=50`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) {
    return { avgRating: null, reviewCount: 0 };
  }
  const data = (await res.json()) as {
    reviews?: Array<{ comments?: Array<{ userComment?: { starRating?: number } }> }>;
  };
  const reviews = data.reviews || [];
  let sum = 0;
  let count = 0;
  for (const r of reviews) {
    const stars = r.comments?.[0]?.userComment?.starRating;
    if (typeof stars === "number") {
      sum += stars;
      count++;
    }
  }
  return {
    avgRating: count > 0 ? Number((sum / count).toFixed(2)) : null,
    reviewCount: count,
  };
}

type ReviewTheme = { label: string; kind: "praise" | "issue"; count: number };
type ReviewRow = { at: string; updated: string; stars: number; themes: ReviewTheme[] };
type ReviewApp = {
  packageName: string; status: "ok" | "partial" | "unavailable";
  scope: "archive" | "recent" | "unavailable"; historyComplete: boolean;
  from: string | null; to: string | null; count: number | null; average: number | null;
  stars: Record<string, number>; themes: ReviewTheme[];
};

const reviewSummaryCache = new Map<string, { until: number; body: unknown }>();
const REVIEW_RULES: Array<[string, "praise" | "issue", RegExp]> = [
  ["Abstürze & Hänger", "issue", /\b(?:crash\w*|freez\w*|absturz|abstürz\w*|stürzt\s+ab|friert\s+ein|hängt)\b/iu],
  ["Werbung", "issue", /(?:too many ads|too much advertising|too much ads|zu viel(?:e)? werbung|zu viele anzeigen|nervige werbung|annoying ads)/iu],
  ["Tempo & Leistung", "issue", /(?:\bslow\b|\blag(?:gy|s)?\b|langsam|ruckelt|lädt (?:nicht|zu lange))/iu],
  ["Fehler & Bedienprobleme", "issue", /(?:does not work|doesn.t work|not working|funktioniert nicht|klappt nicht|[a-z] bug\b|\bbug[s]?\b)/iu],
  ["Einfache Bedienung", "praise", /(?:easy to use|user.friendl\w*|intu(itiv|itive)|einfach zu bedienen|leicht zu bedienen|übersichtlich)/iu],
  ["Design & Optik", "praise", /(?:beautiful|looks great|nice design|great graphics|schönes design|schön gestaltet|tolle grafik|gute grafik)/iu],
  ["Spaß & Spielgefühl", "praise", /(?:fun to play|really fun|enjoyable|macht spaß|viel spaß|unterhaltsam)/iu],
  ["Nutzwert", "praise", /(?:very useful|helpful|really useful|hilfreich|praktisch|sehr nützlich)/iu],
];

function classifyReview(text: string, stars: number): ReviewTheme[] {
  return REVIEW_RULES.filter(([, kind, re]) =>
    (kind === "issue" ? stars <= 3 : stars >= 4) && re.test(text)
  ).map(([label, kind]) => ({label, kind, count: 1}));
}

function reviewCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const finish = () => { row.push(cell); if (row.some(Boolean)) rows.push(row); row = []; cell = ""; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      finish();
    } else cell += ch;
  }
  if (quoted) throw new Error("invalid csv");
  if (cell || row.length) finish();
  return rows;
}

function readReviewExport(bytes: Uint8Array, pkg: string, file: string, rows: Map<string, ReviewRow>): boolean {
  const decoder = bytes[0] === 255 && bytes[1] === 254 || bytes[1] === 0
    ? "utf-16le" : bytes[0] === 254 && bytes[1] === 255 || bytes[0] === 0 ? "utf-16be" : "utf-8";
  const [header, ...data] = reviewCsv(new TextDecoder(decoder).decode(bytes));
  if (!header) return false;
  const names = header.map((v) => v.trim().toLowerCase());
  const col = (name: string) => names.indexOf(name.toLowerCase());
  const pc = col("Package Name"), dc = col("Review Submit Date and Time");
  const sc = col("Star Rating"), up = col("Review Last Update Date and Time");
  const tc = col("Review Text"), tt = col("Review Title"), lc = col("Review Link");
  if (pc < 0 || dc < 0 || sc < 0 || tc < 0) return false;
  let valid = true;
  data.forEach((v, index) => {
    const value = Number(v[sc]), submitted = Date.parse(v[dc] ?? "");
    if (v[pc] !== pkg || !Number.isInteger(value) || value < 1 || value > 5 || !Number.isFinite(submitted)) { valid = false; return; }
    const title = tt < 0 ? "" : v[tt] ?? "";
    const body = v[tc] ?? "";
    if (!title.trim() && !body.trim()) return; // reviews, not ratings without text
    const modified = up < 0 ? NaN : Date.parse(v[up] ?? "");
    const at = new Date(submitted).toISOString();
    const updated = Number.isFinite(modified) ? new Date(modified).toISOString() : at;
    const key = (lc >= 0 && v[lc]?.trim()) || file + "#" + index;
    if ((rows.get(key)?.updated ?? "") > updated) return;
    rows.set(key, {at, updated, stars: value, themes: classifyReview(title + " " + body, value)});
  });
  return valid;
}

function reviewResult(packageName: string, scope: ReviewApp["scope"], status: ReviewApp["status"], rows: Map<string, ReviewRow>): ReviewApp {
  const stars: Record<string, number> = {"1":0,"2":0,"3":0,"4":0,"5":0};
  const themes = new Map<string, ReviewTheme>();
  let sum = 0, from: string | null = null, to: string | null = null;
  for (const row of rows.values()) {
    stars[row.stars]++;
    sum += row.stars;
    if (!from || row.at < from) from = row.at;
    if (!to || row.at > to) to = row.at;
    for (const t of row.themes) {
      const current = themes.get(t.label);
      if (current) current.count++;
      else themes.set(t.label, {...t});
    }
  }
  return {packageName,scope,status,historyComplete:scope==="archive" && status==="ok",from,to,
    count:status === "unavailable" ? null : rows.size,average:rows.size ? Math.round(sum / rows.size * 100) / 100 : null,
    stars,themes:[...themes.values()].sort((a,b)=>b.count-a.count || a.label.localeCompare(b.label))};
}

async function fetchReviewReportFiles(token: string, bucket: string, pkg: string) {
  const prefix = "reviews/reviews_" + pkg + "_";
  const url = new URL("https://storage.googleapis.com/storage/v1/b/" + encodeURIComponent(bucket) + "/o");
  url.searchParams.set("prefix", prefix);
  url.searchParams.set("fields", "nextPageToken,items(name,size)");
  url.searchParams.set("maxResults", "1000");
  const res = await fetch(url, {headers:{Authorization:"Bearer " + token}});
  if (!res.ok) throw new Error("review exports unavailable");
  const data = await res.json() as {nextPageToken?: string; items?: {name:string;size?:string}[]};
  const files = (data.items || []).filter(f=>f.name.startsWith(prefix) && /^\d{6}\.csv$/.test(f.name.slice(prefix.length)))
    .sort((a,b)=>b.name.localeCompare(a.name));
  return {files, incomplete:!!data.nextPageToken};
}

async function recentReviewSummary(token: string, pkg: string): Promise<ReviewApp> {
  const rows = new Map<string, ReviewRow>();
  const url = new URL("https://androidpublisher.googleapis.com/androidpublisher/v3/applications/" + encodeURIComponent(pkg) + "/reviews");
  url.searchParams.set("maxResults","100");
  try {
    let next: string | undefined;
    for (let page=0;page<2;page++) {
    if (next) url.searchParams.set("token",next);
    const res = await fetch(url, {headers:{Authorization:"Bearer " + token}});
    if (!res.ok) throw new Error("recent reviews unavailable");
    const result = await res.json() as {tokenPagination?: {nextPageToken?:string}; reviews?: Array<{
      reviewId?: string; comments?: Array<{userComment?: {text?:string; starRating?:number; lastModified?: {seconds?:string|number}}}>;
    }>};
    for (const [index, review] of (result.reviews ?? []).entries()) {
      const c = review.comments?.find(x=>x.userComment)?.userComment;
      const stars = c?.starRating ?? 0;
      const seconds = Number(c?.lastModified?.seconds);
      if (!c?.text?.trim() || !Number.isInteger(stars) || stars < 1 || stars > 5 || !Number.isFinite(seconds)) continue;
      const at = new Date(seconds * 1000).toISOString();
      rows.set(review.reviewId || page + ":" + index, {at,updated:at,stars,themes:classifyReview(c.text,stars)});
    }
    next = result.tokenPagination?.nextPageToken;
    if (!next) break;
    }
    return reviewResult(pkg,"recent",next ? "partial" : "ok",rows);
  } catch {
    return rows.size ? reviewResult(pkg,"recent","partial",rows) : reviewResult(pkg,"unavailable","unavailable",rows);
  }
}

async function handleReviewSummary(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method !== "GET") return jsonResponse({error:"METHOD_NOT_ALLOWED"},request,405);
  if (!await verifyGoogleUser(request)) return jsonResponse({error:"UNAUTHORIZED"},request,403);
  const pkgList = (url.searchParams.get("packages") ?? "").split(",").filter(Boolean);
  if (!pkgList.length || pkgList.length > 8 || pkgList.some(p=>p.length>180 || !/^[a-zA-Z][\w]*(?:\.[a-zA-Z][\w]*)+$/.test(p)))
    return jsonResponse({error:"INVALID_PACKAGES"},request,400);
  const packages = [...new Set(pkgList)].sort();
  const key = packages.join(",");
  const cached = reviewSummaryCache.get(key);
  if (cached && cached.until > Date.now()) return jsonResponse(cached.body,request);
  if (!env.GOOGLE_SERVICE_ACCOUNT_JSON) return jsonResponse({status:"unavailable",error:"NOT_CONFIGURED"},request,503);
  try {
    const token = await getGoogleAccessToken(JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON) as ServiceAccountKey);
    const bucket = env.PLAY_GCS_BUCKET;
    const inventories = await Promise.all(packages.map(async (pkg) =>
      bucket ? fetchReviewReportFiles(token,bucket,pkg).catch(()=>null) : null
    ));
    const planned = packages.map(()=>0);
    // Round robin across apps with export files, reserving room for listing, authorization and API fallbacks.
    for (let remaining = 20; remaining > 0;) {
      let found = false;
      for (let i=0;i<planned.length && remaining>0;i++) {
        if (planned[i] < (inventories[i]?.files.length ?? 0)) { planned[i]++; remaining--; found=true; }
      }
      if (!found) break;
    }
    const apps = [];
    for (const [i,pkg] of packages.entries()) {
      const inv = inventories[i];
      if (!bucket || !inv?.files.length) { apps.push(await recentReviewSummary(token,pkg)); continue; }
      const rows = new Map<string, ReviewRow>();
      let processed=0, incomplete=inv.incomplete || planned[i]<inv.files.length;
      for (const f of inv.files.slice(0,planned[i])) {
        if (Number(f.size ?? 0)>2*1024*1024) { incomplete=true; continue; }
        try {
          const objectUrl = "https://storage.googleapis.com/storage/v1/b/"+encodeURIComponent(bucket)+"/o/"+encodeURIComponent(f.name)+"?alt=media";
          const file = await fetch(objectUrl,{headers:{Authorization:"Bearer "+token}});
          if (!file.ok) { incomplete=true; continue; }
          const bytes = new Uint8Array(await file.arrayBuffer());
          if (bytes.length>2*1024*1024) { incomplete=true; continue; }
          if (readReviewExport(bytes,pkg,f.name,rows)) processed++;
          else incomplete=true;
        } catch { incomplete=true; }
      }
      apps.push(processed || rows.size ? reviewResult(pkg,"archive",incomplete?"partial":"ok",rows) : await recentReviewSummary(token,pkg));
    }
    const ticks = apps.flatMap(a=>[a.from,a.to].filter((x):x is string=>x!==null)).sort();
    const body = {status:apps.every(a=>a.status==="unavailable")?"unavailable":apps.some(a=>a.status!=="ok")?"partial":"ok",
      source:"Google Play Console", from:ticks[0]??null,to:ticks.length?ticks[ticks.length-1]:null,
      fetchedAt:new Date().toISOString(),historyComplete:apps.every(a=>a.historyComplete),apps};
    if (body.status==="ok") {
      if (reviewSummaryCache.size >= 64) reviewSummaryCache.delete(reviewSummaryCache.keys().next().value as string);
      reviewSummaryCache.set(key,{until:Date.now()+15*60*1000,body});
    }
    return jsonResponse(body,request);
  } catch {
    return jsonResponse({status:"unavailable",error:"READ_FAILED"},request,502);
  }
}


async function isAuthorizedRequest(request: Request, env: Env): Promise<boolean> {
  const apiKey = request.headers.get("X-Api-Key")?.trim();
  if (apiKey && env.AI_API_KEY && apiKey === env.AI_API_KEY) {
    return true;
  }
  return verifyGoogleUser(request);
}

let cachedAdMobToken: { token: string; expiresAt: number } | null = null;

async function getAdMobAccessToken(env: Env): Promise<string | null> {
  if (!env.ADMOB_CLIENT_ID || !env.ADMOB_CLIENT_SECRET || !env.ADMOB_REFRESH_TOKEN) return null;
  if (cachedAdMobToken && cachedAdMobToken.expiresAt > Date.now()) return cachedAdMobToken.token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.ADMOB_CLIENT_ID,
      client_secret: env.ADMOB_CLIENT_SECRET,
      refresh_token: env.ADMOB_REFRESH_TOKEN,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) return null;
  cachedAdMobToken = { token: data.access_token, expiresAt: Date.now() + 50 * 60 * 1000 };
  return data.access_token;
}


const monthOf=(d:Date)=>d.toISOString().slice(0,7);
let commerceCache:{expires:number;data:any}|null=null;
let commercePending:Promise<any>|null=null;
let adsCache:{expires:number;data:any}|null=null;
let adsPending:Promise<any>|null=null;
async function getAdsSummary(env:Env){
  if(adsCache&&adsCache.expires>Date.now())return adsCache.data;
  if(adsPending)return adsPending;
  adsPending=(async()=>{
    try{const live=await fetchAdsSummary(env);if(live.status!=="unavailable")return live;}catch{}
    const raw=await env.METRICS_KV?.get("admob_summary_v1");
    if(raw){try{const saved=JSON.parse(raw);return {...saved,status:saved.period===monthOf(new Date())?"ok":"partial"};}catch{}}
    return {status:"unavailable",reason:"AdMob-Lesezugang und privater Export fehlen"};
  })();
  try{const data=await adsPending;adsCache={expires:Date.now()+15*60*1000,data};return data;}finally{adsPending=null;}
}
async function fetchAdsSummary(env:Env){
  const token=await getAdMobAccessToken(env);
  if(!token||!env.ADMOB_PUBLISHER_ID)return {status:"unavailable",reason:"AdMob-Lesezugang nicht bestätigt"};
  const root="https://admob.googleapis.com/v1/accounts/"+encodeURIComponent(env.ADMOB_PUBLISHER_ID.replace(/^accounts\//,""));
  const headers={Authorization:"Bearer "+token};
  const apps:any[]=[];let next="";let pages=0;const seenPages=new Set<string>();
  do{
    if(pages++>=5||seenPages.has(next))throw Error("ADMOB_LIMIT");seenPages.add(next);
    const url=new URL(root+"/apps");url.searchParams.set("pageSize","100");if(next)url.searchParams.set("pageToken",next);
    const res=await fetch(url,{headers});if(!res.ok)throw Error("ADMOB_APPS");
    const payload:any=await res.json();apps.push(...(payload.apps||[]));next=payload.nextPageToken||"";
    if(apps.length>500)throw Error("ADMOB_LIMIT");
  }while(next);
  const pacific=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const get=(k:string)=>Number(pacific.find(x=>x.type===k)?.value);
  const end=new Date(Date.UTC(get('year'),get('month')-1,get('day')));const start=new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth(),1));
  const parts=(d:Date)=>({year:d.getUTCFullYear(),month:d.getUTCMonth()+1,day:d.getUTCDate()});
  const res=await fetch(root+"/networkReport:generate",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({reportSpec:{dateRange:{startDate:parts(start),endDate:parts(end)},dimensions:["APP"],metrics:["ESTIMATED_EARNINGS","IMPRESSIONS","CLICKS","AD_REQUESTS","MATCHED_REQUESTS"],localizationSettings:{currencyCode:"EUR",languageCode:"de-DE"}}})});
  if(!res.ok)throw Error("ADMOB_REPORT");
  const data=aggregateAds(await res.json(),apps);
  const existing=new Set(data.rows.map((r:any)=>r.admobAppId));
  const inventory=apps.filter(a=>a.platform==="ANDROID").map(a=>({admobAppId:a.appId,packageName:a.linkedAppInfo?.appStoreId||null,name:a.linkedAppInfo?.displayName||a.manualAppInfo?.displayName||a.appId,approvalState:a.appApprovalState||null,reportRow:existing.has(a.appId)}));
  return {...data,period:monthOf(end),startDate:start.toISOString().slice(0,10),endDate:end.toISOString().slice(0,10),asOf:new Date().toISOString(),totals:totalsByCurrency(data.rows),inventory,source:"AdMob Network Report",kind:"estimated"};
}
async function getPlaySummary(env:Env,kind:"gross"|"net",period:string){
  if(!env.GOOGLE_SERVICE_ACCOUNT_JSON||!env.PLAY_GCS_BUCKET)return {status:"unavailable",reason:"Play-Lesezugang fehlt",period};
  const token=await getGoogleAccessToken(JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON));
  const suffix=period.replace("-","");
  const prefix=kind==="gross"?"sales/salesreport_"+suffix:"earnings/earnings_"+suffix;
  const list=new URL("https://storage.googleapis.com/storage/v1/b/"+encodeURIComponent(env.PLAY_GCS_BUCKET)+"/o");
  list.searchParams.set("prefix",prefix);list.searchParams.set("fields","items(name,size,updated),nextPageToken");
  const headers={Authorization:"Bearer "+token};
  const res=await fetch(list,{headers});if(!res.ok)return {status:"unavailable",reason:"Play-Finanzberichte nicht lesbar",period};
  const body:any=await res.json();if(body.nextPageToken)throw Error("REPORT_LIMIT");
  const items=(body.items||[]).filter((x:any)=>x.name===prefix+".zip");
  // Unknown adjustment exports may require manual reconciliation. Never present these as a final total.
  if(items.length!==1)return {status:"unavailable",reason:"Monatsreport noch nicht vorhanden oder nicht eindeutig",period};
  if(Number(items[0].size)>8*1024*1024)throw Error("ZIP_LIMIT");
  const file=await fetch("https://storage.googleapis.com/storage/v1/b/"+encodeURIComponent(env.PLAY_GCS_BUCKET)+"/o/"+encodeURIComponent(items[0].name)+"?alt=media",{headers});
  if(!file.ok)throw Error("PLAY_READ");
  const result=aggregatePlay(await readReportZip(await boundedRead(file)),kind);
  return {...result,status:(body.items||[]).length===1&&result.unclassified===0?"ok":"partial",period,source:kind==="gross"?"Google Play Estimated Sales":"Google Play Earnings Report",kind,asOf:items[0].updated||null,totals:totalsByCurrency(result.rows)};
}
async function getCommerce(env:Env){
  if(commerceCache&&commerceCache.expires>Date.now())return commerceCache.data;
  if(commercePending)return commercePending;
  commercePending=(async()=>{
    const now=new Date(),current=monthOf(now),previous=monthOf(new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-1,1)));
    const safe=(p:Promise<any>,reason:string)=>p.catch(()=>({status:"unavailable",reason}));
    const [admob,playGross,playNet]=await Promise.all([safe(getAdsSummary(env),"AdMob-Bericht nicht verfügbar"),safe(getPlaySummary(env,"gross",current),"Aktueller Play-Umsatzbericht nicht verfügbar"),safe(getPlaySummary(env,"net",previous),"Play-Abrechnungsbericht nicht verfügbar")]);
    const data={asOf:now.toISOString(),admob,playGross,playNet};
    commerceCache={expires:Date.now()+15*60*1000,data};return data;
  })();
  try{return await commercePending;}finally{commercePending=null;}
}
async function fetchAdMobForPackage(env:Env,packageName:string){
  const empty={admobEarnings:null,admobImpressions:null,admobClicks:null,admobEcpm:null};
  try{
    const data=await getAdsSummary(env),rows=data.rows?.filter((x:any)=>x.packageName===packageName)||[];
    if(!rows.length||data.currency!=="EUR")return empty;
    const sum=(k:string)=>rows.reduce((s:number,r:any)=>s+r[k],0);
    const impressions=sum("impressions"),earnings=sum("amountMicros")/1e6;
    return {admobEarnings:earnings,admobImpressions:impressions,admobClicks:sum("clicks"),admobEcpm:impressions?1000*earnings/impressions:null};
  }catch{return empty;}
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const url = new URL(request.url);

    // Private aggregate-only routes. No API keys embedded in client code or URL.
    if (url.pathname === "/revenue-summary" || url.pathname === "/social-summary" || url.pathname === "/admob-snapshot") {
      if (!await isAuthorizedRequest(request, env)) return jsonResponse({error:"UNAUTHORIZED"}, request, 403);
      if(url.pathname==="/admob-snapshot"){
      if(!env.METRICS_KV)return jsonResponse({status:"unavailable"},request,503);
      if(request.method!=="POST")return jsonResponse({error:"METHOD"},request,405);
      try{
        const body=JSON.parse(new TextDecoder().decode(await boundedRead(new Response(request.body,{headers:request.headers}),131072)));
        const data=parseAdMobSnapshot(body);
        const oldRaw=await env.METRICS_KV.get("admob_summary_v1");
        if(oldRaw&&Date.parse(JSON.parse(oldRaw).asOf)>Date.parse(data.asOf))return jsonResponse({error:"STALE_SNAPSHOT"},request,409);
        await env.METRICS_KV.put("admob_summary_v1",JSON.stringify(data));
        commerceCache=null;adsCache=null;
        return jsonResponse({status:"ok",asOf:data.asOf,rowCount:data.rows.length},request);
      }catch{return jsonResponse({error:"BAD_SNAPSHOT"},request,400);}
      }
      if (url.pathname === "/revenue-summary") {
        if(request.method!=="GET")return jsonResponse({error:"METHOD"},request,405);
        return jsonResponse(await getCommerce(env),request);
      }
      if (!env.METRICS_KV) return jsonResponse({status:"unavailable",platforms:[]},request);
      if (request.method === "GET") {
        const raw=await env.METRICS_KV.get("social_summary_v1");
        return jsonResponse(raw?JSON.parse(raw):{status:"unavailable",platforms:[]},request);
      }
      if(request.method!=="POST")return jsonResponse({error:"METHOD"},request,405);
      // The signed-in owner or trusted backend may publish aggregate observations
      // actually verified against the official channel dashboard; no raw user data.
      try{
        const body=JSON.parse(new TextDecoder().decode(await boundedRead(new Response(request.body,{headers:request.headers}),16384)));
        const platforms=parseSocialSnapshot(body);
        const oldRaw=await env.METRICS_KV.get("social_summary_v1");
        const old=oldRaw?JSON.parse(oldRaw):{platforms:[]};
        const merged=new Map<string,any>((old.platforms||[]).map((p:any)=>[p.platform,p]));
        for(const p of platforms){
          const prev=merged.get(p.platform);
          if(!prev||Date.parse(p.observedAt)>=Date.parse(prev.observedAt))merged.set(p.platform,p);
        }
        const data={status:"ok",asOf:new Date().toISOString(),platforms:[...merged.values()]};
        await env.METRICS_KV.put("social_summary_v1",JSON.stringify(data));
        return jsonResponse(data,request);
      }catch{return jsonResponse({error:"BAD_SNAPSHOT"},request,400);}
    }

    if (url.pathname === "/reviews-summary") return handleReviewSummary(request, env, url);
    const pathname = url.pathname;
    // Legacy key-bearing paths are retired; credentials belong in X-Api-Key.
    if (pathname.startsWith("/ai/")) return jsonResponse({ error: "Not found" }, request, 404);

    if (pathname === "/health") {
      return jsonResponse(
        {
          ok: true,
          configured: Boolean(env.GOOGLE_SERVICE_ACCOUNT_JSON && env.PLAY_GCS_BUCKET),
        },
        request
      );
    }

    if (pathname === "/play-check") {
      const authorized = await isAuthorizedRequest(request, env);
      if (!authorized) {
        return jsonResponse({ error: "UNAUTHORIZED" }, request, 403);
      }
      if (!env.METRICS_KV) {
        return jsonResponse({ report: null }, request);
      }

      if (request.method === "GET") {
        const raw = await env.METRICS_KV.get("play_check_latest");
        return jsonResponse({ report: raw ? JSON.parse(raw) : null }, request);
      }

      if (request.method === "POST") {
        const prevRaw = await env.METRICS_KV.get("play_check_latest");
        const prevReport = prevRaw ? (JSON.parse(prevRaw) as Record<string, unknown>) : null;
        const checkedAt = new Date().toISOString();
        let reqBody: { packages?: string[]; reset?: boolean } = {};
        try {
          reqBody = (await request.json()) as { packages?: string[]; reset?: boolean };
        } catch {}

        const targetPkgs = Array.isArray(reqBody.packages) && reqBody.packages.length > 0
          ? reqBody.packages.slice(0, 15)
          : [
              "de.appsmakerdeluxe.chiliwise",
              "de.appsmakerdeluxe.shiftano",
              "de.appsmakerdeluxe.batterynivo",
              "de.appsmakerdeluxe.daymigo",
              "de.appsmakerdeluxe.everago",
              "com.appsmakerdeluxe.herbalunio",
              "com.appsmakerdeluxe.brewvori",
              "com.appsmakerdeluxe.noelstoria",
            ];

        const existingItems = !reqBody.reset && prevReport && Array.isArray(prevReport.items)
          ? (prevReport.items as Array<{
              id: string;
              scope: string;
              priority: "hoch" | "mittel" | "info";
              title: string;
              version: string;
              deadline: string;
              source: string;
              url: string;
            }>)
          : [];

        const itemsMap = new Map(existingItems.map((it) => [it.id, it]));
        const sources: Array<{ name: string; status: "aktuell" | "nicht aktuell" | "nicht geprüft"; detail: string }> = [];
        const prevCheckedCount = !reqBody.reset && prevReport && typeof prevReport.checkedAppsCount === "number"
          ? prevReport.checkedAppsCount
          : 0;
        let checkedAppsCount = prevCheckedCount;

        if (env.GOOGLE_SERVICE_ACCOUNT_JSON && env.PLAY_GCS_BUCKET) {
          try {
            const sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON) as ServiceAccountKey;
            const token = await getGoogleAccessToken(sa);
            const vitalsResults = await Promise.all(
              targetPkgs.map(async (pkg) => ({ pkg, ...(await fetchVitals(token, pkg)) }))
            );
            for (const v of vitalsResults) {
              if (typeof v.crashRate === "number" && v.crashRate > 0.0109) {
                const key = `crash:${v.pkg}`;
                itemsMap.set(key, {
                  id: key,
                  scope: v.pkg,
                  priority: "hoch",
                  title: `Erhöhte Crash-Rate (${(v.crashRate * 100).toFixed(2)} %)`,
                  version: "Aktuelle Produktion",
                  deadline: "Sofort prüfen",
                  source: "Play Vitals",
                  url: "https://play.google.com/console/",
                });
              }
              if (typeof v.anrRate === "number" && v.anrRate > 0.0047) {
                const key = `anr:${v.pkg}`;
                itemsMap.set(key, {
                  id: key,
                  scope: v.pkg,
                  priority: "hoch",
                  title: `Erhöhte ANR-Rate (${(v.anrRate * 100).toFixed(2)} %)`,
                  version: "Aktuelle Produktion",
                  deadline: "Sofort prüfen",
                  source: "Play Vitals",
                  url: "https://play.google.com/console/",
                });
              }
            }
            checkedAppsCount = prevCheckedCount + targetPkgs.length;
            sources.push({
              name: "Play Vitals (Reporting API)",
              status: "aktuell",
              detail: `${checkedAppsCount} Apps geprüft`,
            });
          } catch {
            sources.push({
              name: "Play Vitals (Reporting API)",
              status: "nicht aktuell",
              detail: "Abruf fehlgeschlagen – bisherige Daten beibehalten",
            });
          }
        } else {
          sources.push({
            name: "Play Vitals (Reporting API)",
            status: "nicht geprüft",
            detail: "Service-Account-Secret fehlt",
          });
        }

        const hasError = sources.some((s) => s.status === "nicht aktuell");
        if (hasError && prevReport) {
          const merged = {
            ...prevReport,
            lastAttemptAt: checkedAt,
            sources,
          };
          await env.METRICS_KV.put("play_check_latest", JSON.stringify(merged));
          return jsonResponse({ report: merged, partialError: true }, request);
        }

        const report = {
          checkedAt,
          checkedAppsCount,
          sources,
          items: Array.from(itemsMap.values()),
        };
        await env.METRICS_KV.put("play_check_latest", JSON.stringify(report));
        return jsonResponse({ report }, request);
      }
    }

    if (pathname === "/snapshot") {
      const authorized = await isAuthorizedRequest(request, env);
      if (!authorized) {
        return jsonResponse({ error: "UNAUTHORIZED" }, request, 403);
      }
      if (!env.METRICS_KV) {
        return jsonResponse({ snapshot: {} }, request);
      }
      if (request.method === "POST") {
        try {
          const existingRaw = await env.METRICS_KV.get("latest_snapshot");
          if (existingRaw) {
            const existing = JSON.parse(existingRaw) as { savedAt?: number };
            if (existing.savedAt && Date.now() - existing.savedAt < 12 * 3600 * 1000) {
              return jsonResponse({ ok: true, skipped: true }, request);
            }
          }
          const body = JSON.parse(await request.text()) as Record<string, unknown>;
          await env.METRICS_KV.put(
            "latest_snapshot",
            JSON.stringify({ savedAt: Date.now(), snapshot: body })
          );
          return jsonResponse({ ok: true, skipped: false }, request);
        } catch {
          return jsonResponse({ ok: false }, request, 400);
        }
      }
      const raw = await env.METRICS_KV.get("latest_snapshot");
      if (!raw) return jsonResponse({ snapshot: {} }, request);
      const parsed = JSON.parse(raw) as { savedAt?: number; snapshot?: Record<string, unknown> };
      return jsonResponse({ snapshot: parsed.snapshot || parsed, savedAt: parsed.savedAt || null }, request);
    }

    if (pathname === "/summary") {
      const authorized = await isAuthorizedRequest(request, env);
      if (!authorized) {
        return jsonResponse({ error: "UNAUTHORIZED" }, request, 403);
      }
      if (!env.GOOGLE_SERVICE_ACCOUNT_JSON || !env.PLAY_GCS_BUCKET) {
        return jsonResponse({ error: "MISSING_CREDENTIALS" }, request, 503);
      }
      try {
        const sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON) as ServiceAccountKey;
        const token = await getGoogleAccessToken(sa);
        const budget = createInstallBudget();
        const listing = await listInstallObjects(token, env.PLAY_GCS_BUCKET, "stats/installs/installs_", budget, true);
        const objects = listing.objects;
        const pkgSet = new Set<string>();
        for (const item of objects) {
          const m = item.name.match(/^stats\/installs\/installs_([^_]+(?:_[^_]+)*)_\d{6}_overview\.csv$/);
          if (m && m[1]) pkgSet.add(m[1]);
        }
        const packages = Array.from(pkgSet).sort();
        const offset = Math.max(0, Number(url.searchParams.get("offset") || "0") || 0);
        const limit = Math.min(2, Math.max(1, Number(url.searchParams.get("limit") || "2") || 2));
        const slice = packages.slice(offset, offset + limit);
        const results: Array<{ packageName: string } & ReturnType<typeof unknownInstallStats>> = [];
        for (const pkg of slice) {
          const installs = await fetchInstallStatsFromGcs(token, env.PLAY_GCS_BUCKET, pkg, budget, listing, 1);
          results.push({ packageName: pkg, ...installs });
        }
        results.sort((a, b) => (b.totalDownloads ?? -1) - (a.totalDownloads ?? -1));
        const totalDownloads = listing.complete && results.length && results.every(r => typeof r.reportedDeviceInstalls === "number")
          ? results.reduce((s, r) => s + (r.reportedDeviceInstalls ?? 0), 0) : null;
        const activeInstalls = listing.complete && results.length && results.every(r => typeof r.activeInstalls === "number")
          ? results.reduce((s, r) => s + (r.activeInstalls ?? 0), 0) : null;
        return jsonResponse(
          {
            generatedAt: new Date().toISOString(),
            totalApps: listing.complete ? packages.length : null,
            listedApps: packages.length,
            listingComplete: listing.complete,
            listingReason: listing.reason,
            offset,
            limit,
            hasMore: listing.complete && offset + limit < packages.length,
            nextOffset: listing.complete && offset + limit < packages.length ? offset + limit : null,
            totalsInBatch: {
              appCount: results.length,
              totalDownloads,
              reportedDeviceInstalls: totalDownloads,
              activeInstalls,
            },
            apps: results,
          },
          request
        );
      } catch (err) {
        return jsonResponse({ error: err instanceof Error ? err.message : "Unknown error" }, request, 500);
      }
    }

    if (pathname === "/apps") {
      const authorized = await isAuthorizedRequest(request, env);
      if (!authorized) {
        return jsonResponse({ error: "UNAUTHORIZED" }, request, 403);
      }
      if (!env.GOOGLE_SERVICE_ACCOUNT_JSON || !env.PLAY_GCS_BUCKET) {
        return jsonResponse({ error: "MISSING_CREDENTIALS", packages: [] }, request);
      }
      try {
        const sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON) as ServiceAccountKey;
        const token = await getGoogleAccessToken(sa);
        const now = new Date();
        const cutoffDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1));
        const cutoffYm = `${cutoffDate.getUTCFullYear()}${String(cutoffDate.getUTCMonth() + 1).padStart(2, "0")}`;
        const pkgSet = new Set<string>();
        const budget = createInstallBudget();
        const listing = await listInstallObjects(token, env.PLAY_GCS_BUCKET, "stats/installs/installs_", budget, true);
        for (const item of listing.objects) {
          const m = item.name.match(/^stats\/installs\/installs_([^_]+(?:_[^_]+)*)_(\d{6})_overview\.csv$/);
          if (m && m[1] && m[2] >= cutoffYm) pkgSet.add(m[1]);
        }
        return jsonResponse({ packages: Array.from(pkgSet).sort(), listingComplete: listing.complete, listingReason: listing.reason }, request);
      } catch (err) {
        return jsonResponse({ error: err instanceof Error ? err.message : "Unknown error", packages: [] }, request, 500);
      }
    }

    if (pathname === "/metrics") {
      const authorized = await isAuthorizedRequest(request, env);
      if (!authorized) {
        return jsonResponse({ error: "UNAUTHORIZED" }, request, 403);
      }

      const pkg = url.searchParams.get("package")?.trim();
      if (!pkg) {
        return jsonResponse({ error: "Missing ?package= parameter" }, request, 400);
      }

      const fresh = url.searchParams.get("fresh") === "1";
      const cache = caches.default;
      const cacheKey = installCacheKey(env.PLAY_GCS_BUCKET || "unconfigured", "metrics", pkg);
      if (!fresh) {
        const cached = await cache.match(cacheKey);
        if (cached) {
          const cachedBody = await cached.text();
          return new Response(cachedBody, {
            status: 200,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              ...corsHeaders(request),
            },
          });
        }
      }

      if (!env.GOOGLE_SERVICE_ACCOUNT_JSON || !env.PLAY_GCS_BUCKET) {
        return jsonResponse(
          {
            configured: false,
            error: "MISSING_CREDENTIALS",
            packageName: pkg,
          },
          request
        );
      }

      try {
        const sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON) as ServiceAccountKey;
        const token = await getGoogleAccessToken(sa);
async function fetchCountryBreakdownFromGcs(
  token: string, bucket: string, packageName: string, budget: InstallBudget,
  listing: Awaited<ReturnType<typeof listInstallObjects>>
) {
  const unavailable = (reason: string, month: string | null = null) =>
    ({ rows: [] as Array<{ country: string; downloads: number; activeInstalls: number | null }>, coverage: { complete:false, month, reason, from:null, to:null, scope:"latest_available_month" } });
  if (!listing.complete) return unavailable("listing_partial");
  const prefix = "stats/installs/installs_" + packageName + "_";
  const files = listing.objects.filter(i => i.name.startsWith(prefix) && /^\d{6}_country\.csv$/.test(i.name.slice(prefix.length))).sort((a,b)=>a.name.localeCompare(b.name));
  const file = files.at(-1);
  if (!file) return unavailable("no_country_report");
  const name = file.name, month = name.slice(prefix.length, prefix.length + 6);
  if (!file.generation || (file.size !== null && file.size > INSTALL_LIMITS.csvBytes))
    return unavailable("country_report_size_or_generation", month);
  if (!budget.can("csv")) return unavailable("request_budget", month);
  const key = installCacheKey(bucket, "country", packageName);
  let previous: any;
  try { previous = await readInstallCache(key, budget); }
  catch { return unavailable("request_budget", month); }
  if (previous.generation === file.generation && previous.name === name && previous.result &&
      (previous.result.coverage.complete || previous.attempts >= 2 || Date.now() < previous.retryAt)) return previous.result;
  const save = async (result: ReturnType<typeof unavailable>) => {
    await writeInstallCache(key, { name, generation: file.generation, result,
      attempts: (previous.generation === file.generation && previous.name === name ? previous.attempts || 0 : 0) + 1,
      retryAt: Date.now() + 3600000 }, 86400, budget);
    return result;
  };
  try {
    const text = decodeCsv(await readInstallGcs(token, "https://storage.googleapis.com/storage/v1/b/" + encodeURIComponent(bucket) + "/o/" + encodeURIComponent(name) + "?alt=media", "csv", budget));
    budget.parse(text.length);
    return save(parseCountrySummary(text, packageName, month));
  } catch (e) { return e instanceof InstallBudgetExceeded ? unavailable("request_budget", month) : save(unavailable("country_report_unavailable_or_budget", month)); }
}

        const budget = createInstallBudget();
        const listing = await listInstallObjects(token, env.PLAY_GCS_BUCKET, "stats/installs/installs_" + pkg + "_", budget);
        const installs = await fetchInstallStatsFromGcs(token, env.PLAY_GCS_BUCKET, pkg, budget, listing);
        const country = await fetchCountryBreakdownFromGcs(token, env.PLAY_GCS_BUCKET, pkg, budget, listing);
        const [vitals, reviews, admob] = await Promise.all([
          fetchVitals(token, pkg),
          fetchReviewsSummary(token, pkg),
          fetchAdMobForPackage(env, pkg),
        ]);

        const payload = {
          configured: true,
          packageName: pkg,
          ...installs,
          crashRate: vitals.crashRate,
          anrRate: vitals.anrRate,
          avgRating: reviews.avgRating,
          reviewCount: reviews.reviewCount,
          admobEarnings: admob.admobEarnings,
          admobImpressions: admob.admobImpressions,
          admobClicks: admob.admobClicks,
          admobEcpm: admob.admobEcpm,
          topCountries: country.rows,
          countryCoverage: country.coverage,
          fetchedAt: new Date().toISOString(),
        };
        const bodyStr = JSON.stringify(payload);
        await cache.put(
          cacheKey,
          new Response(bodyStr, {
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "public, max-age=900",
            },
          })
        );
        return new Response(bodyStr, {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            ...corsHeaders(request),
          },
        });
      } catch (err) {
        return jsonResponse(
          {
            configured: true,
            error: err instanceof Error ? err.message : "Unknown error",
            packageName: pkg,
          },
          request,
          500
        );
      }
    }

    return jsonResponse({ error: "Not found" }, request, 404);
  },
};

