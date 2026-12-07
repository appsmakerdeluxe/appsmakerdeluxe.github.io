export interface Env {
  GOOGLE_SERVICE_ACCOUNT_JSON?: string;
  PLAY_GCS_BUCKET?: string;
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

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("Origin") || "";
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : "https://appsmakerdeluxe.github.io";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
  };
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
  return tokenData.access_token;
}

async function fetchInstallStatsFromGcs(
  token: string,
  bucket: string,
  packageName: string
): Promise<{ totalDownloads: number | null; activeInstalls: number | null; dailyInstalls: number | null }> {
  const now = new Date();
  const ym = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const objectName = `stats/installs/installs_${packageName}_${ym}_overview.csv`;
  const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectName)}?alt=media`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    return { totalDownloads: null, activeInstalls: null, dailyInstalls: null };
  }

  const buf = await res.arrayBuffer();
  // Play Console CSVs are often UTF-16LE with BOM
  let text: string;
  const bytes = new Uint8Array(buf);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    text = new TextDecoder("utf-16le").decode(buf);
  } else {
    text = new TextDecoder("utf-8").decode(buf);
  }

  const lines = text.trim().split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return { totalDownloads: null, activeInstalls: null, dailyInstalls: null };
  }

  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const lastRow = lines[lines.length - 1].split(",").map((c) => c.trim());

  const findCol = (keywords: string[]) =>
    headers.findIndex((h) => keywords.every((k) => h.includes(k)));

  const activeIdx = findCol(["active", "device", "installs"]);
  const dailyIdx = findCol(["daily", "user", "installs"]);
  const totalIdx = findCol(["total", "user", "installs"]);

  const parseNum = (idx: number) =>
    idx >= 0 && lastRow[idx] && !Number.isNaN(Number(lastRow[idx])) ? Number(lastRow[idx]) : null;

  return {
    totalDownloads: parseNum(totalIdx),
    activeInstalls: parseNum(activeIdx),
    dailyInstalls: parseNum(dailyIdx),
  };
}

async function fetchVitals(
  token: string,
  packageName: string
): Promise<{ crashRate: number | null; anrRate: number | null }> {
  const end = new Date();
  const start = new Date(end.getTime() - 7 * 86400 * 1000);
  const body = JSON.stringify({
    timelineSpec: {
      aggregationPeriod: "DAILY",
      startTime: { year: start.getUTCFullYear(), month: start.getUTCMonth() + 1, day: start.getUTCDate() },
      endTime: { year: end.getUTCFullYear(), month: end.getUTCMonth() + 1, day: end.getUTCDate() },
    },
    metrics: ["crashRate"],
  });

  const crashRes = await fetch(
    `https://playdeveloperreporting.googleapis.com/v1beta1/apps/${encodeURIComponent(packageName)}/crashRateMetricSet:query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body,
    }
  );

  let crashRate: number | null = null;
  if (crashRes.ok) {
    const data = (await crashRes.json()) as { rows?: Array<{ metrics?: Array<{ decimalValue?: { value?: string } }> }> };
    const rows = data.rows || [];
    if (rows.length > 0) {
      const val = rows[rows.length - 1]?.metrics?.[0]?.decimalValue?.value;
      if (val !== undefined) crashRate = Number(val);
    }
  }

  return { crashRate, anrRate: null };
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return jsonResponse(
        {
          ok: true,
          configured: Boolean(env.GOOGLE_SERVICE_ACCOUNT_JSON && env.PLAY_GCS_BUCKET),
        },
        request
      );
    }

    if (url.pathname === "/metrics") {
      const pkg = url.searchParams.get("package")?.trim();
      if (!pkg) {
        return jsonResponse({ error: "Missing ?package= parameter" }, request, 400);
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
        const [installs, vitals, reviews] = await Promise.all([
          fetchInstallStatsFromGcs(token, env.PLAY_GCS_BUCKET, pkg),
          fetchVitals(token, pkg),
          fetchReviewsSummary(token, pkg),
        ]);

        return jsonResponse(
          {
            configured: true,
            packageName: pkg,
            totalDownloads: installs.totalDownloads,
            activeInstalls: installs.activeInstalls,
            dailyInstalls: installs.dailyInstalls,
            crashRate: vitals.crashRate,
            anrRate: vitals.anrRate,
            avgRating: reviews.avgRating,
            reviewCount: reviews.reviewCount,
            fetchedAt: new Date().toISOString(),
          },
          request
        );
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
