(()=>{
let commerceAdMobToken = null;
async function getAdMobAccessToken(env) {
 if (!env.ADMOB_CLIENT_ID || !env.ADMOB_CLIENT_SECRET || !env.ADMOB_REFRESH_TOKEN) return null;
 if (commerceAdMobToken && commerceAdMobToken.expiresAt>Date.now()) return commerceAdMobToken.token;
 const result=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:env.ADMOB_CLIENT_ID,client_secret:env.ADMOB_CLIENT_SECRET,refresh_token:env.ADMOB_REFRESH_TOKEN,grant_type:"refresh_token"})});
 if(!result.ok) return null; const data=await result.json(); if(!data.access_token)return null; commerceAdMobToken={token:data.access_token,expiresAt:Date.now()+50*60*1000}; return data.access_token;
}

    function parseCsv(text) {
        const rows = [];
        let row = [], val = "", quoted = false;
        for(let i = 0; i < text.length; i++){
            const c = text[i];
            if (quoted) {
                if (c === '"' && text[i + 1] === '"') {
                    val += '"';
                    i++;
                } else if (c === '"') quoted = false;
                else val += c;
            } else if (c === '"' && !val) quoted = true;
            else if (c === ',') {
                row.push(val);
                val = "";
            } else if (c === '\n') {
                row.push(val.replace(/\r$/, ""));
                if (row.some(Boolean)) rows.push(row);
                row = [];
                val = "";
            } else val += c;
        }
        if (quoted) throw Error("CSV_INVALID");
        if (row.length || val) {
            row.push(val.replace(/\r$/, ""));
            if (row.some(Boolean)) rows.push(row);
        }
        return rows;
    }
    function moneyMicros(value) {
        const n = String(value ?? "").trim().replace(/,/g, "");
        if (!/^-?\d+(?:\.\d{1,6})?$/.test(n)) throw Error("AMOUNT_INVALID");
        const x = Math.round(Number(n) * 1e6);
        if (!Number.isSafeInteger(x)) throw Error("AMOUNT_INVALID");
        return x;
    }
    function aggregatePlay(csvs, kind) {
        const output = new Map();
        let excluded = 0, unclassified = 0;
        for (const csv of csvs){
            const rows = parseCsv(csv);
            const cols = rows.shift()?.map((x)=>x.replace(/^\uFEFF/, "").trim().toLowerCase()) ?? [];
            const required = kind === "gross" ? [
                "package id",
                "product type",
                "currency of sale",
                "charged amount",
                "financial status"
            ] : [
                "package id",
                "product type",
                "merchant currency",
                "amount (merchant currency)",
                "transaction type"
            ];
            const ix = required.map((x)=>cols.indexOf(x));
            if (ix.some((x)=>x < 0)) throw Error("REPORT_SCHEMA");
            for (const row of rows){
                const [pkg, type, cur, amount, state] = ix.map((x)=>row[x]);
                if (![
                    "one-time product",
                    "in-app product",
                    "subscription"
                ].includes(String(type).toLowerCase())) {
                    excluded++;
                    if (String(type).toLowerCase() !== "paid app") unclassified++;
                    continue;
                }
                if (!/^[a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+$/.test(pkg) || !/^[A-Z]{3}$/.test(cur)) throw Error("REPORT_SCHEMA");
                const status = String(state).toLowerCase().trim();
                let micros = moneyMicros(amount);
                if (kind === "gross") {
                    if (status === "charged") micros = Math.abs(micros);
                    else if ([
                        "refund",
                        "refunded",
                        "partial refund"
                    ].includes(status)) micros = -Math.abs(micros);
                    else throw Error("UNKNOWN_SALES_STATUS");
                }
                const key = pkg + "|" + cur;
                const prev = output.get(key) || 0;
                if (!Number.isSafeInteger(prev + micros)) throw Error("AMOUNT_INVALID");
                output.set(key, prev + micros);
            }
        }
        return {
            rows: [
                ...output
            ].map(([key, micros])=>{
                const [packageName, currency] = key.split("|");
                return {
                    packageName,
                    currency,
                    amountMicros: micros
                };
            }),
            excluded,
            unclassified
        };
    }
    function aggregateAds(messages, apps) {
        if (!Array.isArray(messages)) throw Error("REPORT_SCHEMA");
        const header = messages[0]?.header, footer = messages.at(-1)?.footer;
        const currency = header?.localizationSettings?.currencyCode;
        if (!footer || !currency || !header?.reportingTimeZone) throw Error("REPORT_SCHEMA");
        const map = new Map(apps.filter((a)=>a.platform === "ANDROID" && a.linkedAppInfo?.appStoreId).map((a)=>[
                a.appId,
                a.linkedAppInfo.appStoreId
            ]));
        const rows = [];
        const seen = new Set();
        for (const msg of messages){
            if (!msg.row) continue;
            const a = msg.row.dimensionValues?.APP;
            const mv = msg.row.metricValues;
            if (!a?.value || seen.has(a.value)) throw Error("REPORT_SCHEMA");
            seen.add(a.value);
            const val = (name, key)=>{
                const s = mv?.[name]?.[key];
                if (s == null || !/^\d+$/.test(String(s)) || !Number.isSafeInteger(Number(s))) throw Error("REPORT_SCHEMA");
                return Number(s);
            };
            rows.push({
                admobAppId: a.value,
                packageName: map.get(a.value) || null,
                name: a.displayLabel || a.value,
                currency,
                amountMicros: val("ESTIMATED_EARNINGS", "microsValue"),
                impressions: val("IMPRESSIONS", "integerValue"),
                clicks: val("CLICKS", "integerValue"),
                requests: val("AD_REQUESTS", "integerValue"),
                matchedRequests: val("MATCHED_REQUESTS", "integerValue")
            });
        }
        return {
            status: footer.warnings?.length || Number(footer.matchingRowCount) > rows.length ? "partial" : "ok",
            currency,
            timezone: header.reportingTimeZone,
            rows
        };
    }
    function totalsByCurrency(rows) {
        const totals = new Map();
        for (const { currency, amountMicros } of rows){
            let n = (totals.get(currency) || 0) + amountMicros;
            if (!Number.isSafeInteger(n)) throw Error("AMOUNT_INVALID");
            totals.set(currency, n);
        }
        return Object.fromEntries(totals);
    }
    function parseSocialSnapshot(payload) {
        if (!payload || !Array.isArray(payload.platforms) || payload.platforms.length > 3) throw Error("BAD_SNAPSHOT");
        const seen = new Set();
        return payload.platforms.map((p)=>{
            if (![
                "youtube",
                "instagram",
                "tiktok"
            ].includes(p.platform) || seen.has(p.platform)) throw Error("BAD_SNAPSHOT");
            seen.add(p.platform);
            if (![
                "ok",
                "partial",
                "unavailable"
            ].includes(p.status)) throw Error("BAD_SNAPSHOT");
            if (!/^[a-zA-Z0-9_.@-]{1,100}$/.test(p.account) || ![
                "YouTube Studio",
                "Instagram Insights",
                "TikTok Studio",
                "YouTube Analytics API",
                "Instagram Graph API",
                "TikTok Display API"
            ].includes(p.source)) throw Error("BAD_SNAPSHOT");
            if (!/^\d{4}-\d{2}-\d{2}$/.test(p.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(p.endDate) || p.startDate > p.endDate || !Number.isFinite(Date.parse(p.observedAt)) || Date.parse(p.observedAt) > Date.now() + 60000) throw Error("BAD_SNAPSHOT");
            const count = (x)=>{
                if (x == null) return null;
                if (!Number.isSafeInteger(x) || x < 0) throw Error("BAD_SNAPSHOT");
                return x;
            };
            return {
                platform: p.platform,
                status: p.status,
                account: p.account,
                source: p.source,
                startDate: p.startDate,
                endDate: p.endDate,
                observedAt: p.observedAt,
                views: p.status === "unavailable" ? null : count(p.views),
                reach: p.status === "unavailable" ? null : count(p.reach),
                followers: p.status === "unavailable" ? null : count(p.followers)
            };
        });
    }
    const MAX_ZIP = 8 * 1024 * 1024, MAX_CSV = 24 * 1024 * 1024;
    async function readReportZip(buf) {
        if (buf.byteLength > MAX_ZIP || buf.byteLength < 22) throw Error("ZIP_LIMIT");
        const d = new DataView(buf), b = new Uint8Array(buf);
        let e = -1;
        for(let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--)if (d.getUint32(i, true) === 0x06054b50 && i + 22 + d.getUint16(i + 20, true) === buf.byteLength) {
            e = i;
            break;
        }
        if (e < 0 || d.getUint16(e + 4, true) || d.getUint16(e + 6, true)) throw Error("ZIP_FORMAT");
        const count = d.getUint16(e + 10, true);
        let offset = d.getUint32(e + 16, true);
        if (count > 32 || offset >= e) throw Error("ZIP_FORMAT");
        const csvs = [];
        let total = 0;
        for(let i = 0; i < count; i++){
            if (offset + 46 > e || d.getUint32(offset, true) !== 0x02014b50) throw Error("ZIP_FORMAT");
            const flags = d.getUint16(offset + 8, true), method = d.getUint16(offset + 10, true), comp = d.getUint32(offset + 20, true), size = d.getUint32(offset + 24, true);
            const nameLen = d.getUint16(offset + 28, true), extra = d.getUint16(offset + 30, true), comment = d.getUint16(offset + 32, true), local = d.getUint32(offset + 42, true);
            const name = new TextDecoder().decode(b.subarray(offset + 46, offset + 46 + nameLen));
            offset += 46 + nameLen + extra + comment;
            if (!name.toLowerCase().endsWith(".csv")) continue;
            total += size;
            if (total > MAX_CSV || flags & 1 || ![
                0,
                8
            ].includes(method) || local + 30 > e || d.getUint32(local, true) !== 0x04034b50) throw Error("ZIP_FORMAT");
            const start = local + 30 + d.getUint16(local + 26, true) + d.getUint16(local + 28, true);
            if (start + comp > e) throw Error("ZIP_FORMAT");
            let bytes = b.subarray(start, start + comp);
            if (method === 8) {
                const reader = new Blob([
                    bytes
                ]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
                const chunks = [];
                let length = 0;
                try {
                    while(true){
                        const { done, value } = await reader.read();
                        if (done) break;
                        length += value.length;
                        if (length > size || length > MAX_CSV) throw Error("ZIP_LIMIT");
                        chunks.push(value);
                    }
                } finally{
                    await reader.cancel().catch(()=>{});
                }
                bytes = new Uint8Array(length);
                let p = 0;
                for (const c of chunks){
                    bytes.set(c, p);
                    p += c.length;
                }
            }
            if (bytes.length !== size) throw Error("ZIP_FORMAT");
            const enc = bytes[0] === 255 && bytes[1] === 254 ? "utf-16le" : bytes[0] === 254 && bytes[1] === 255 ? "utf-16be" : "utf-8";
            csvs.push(new TextDecoder(enc, {
                fatal: true, ignoreBOM: false
            }).decode(bytes));
        }
        if (!csvs.length) throw Error("ZIP_NO_CSV");
        return csvs;
    }
    async function boundedRead(response, max = MAX_ZIP) {
        if (Number(response.headers.get("Content-Length")) > max || !response.body) throw Error("REPORT_LIMIT");
        const reader = response.body.getReader(), chunks = [];
        let length = 0;
        try {
            while(true){
                const { done, value } = await reader.read();
                if (done) break;
                length += value.length;
                if (length > max) throw Error("REPORT_LIMIT");
                chunks.push(value);
            }
        } finally{
            await reader.cancel().catch(()=>{});
        }
        const data = new Uint8Array(length);
        let p = 0;
        for (const c of chunks){
            data.set(c, p);
            p += c.length;
        }
        return data.buffer;
    }
    function parseAdMobSnapshot(input) {
        if (!input || input.source !== "AdMob Network Report export" || input.currency !== "EUR" || !/^\d{4}-\d{2}-\d{2}$/.test(input.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(input.endDate) || input.startDate > input.endDate || input.startDate.slice(0, 7) !== input.endDate.slice(0, 7) || !Number.isFinite(Date.parse(input.observedAt)) || Date.parse(input.observedAt) > Date.now() + 60000 || !Array.isArray(input.rows) || input.rows.length > 500) throw Error("BAD_ADMOB_SNAPSHOT");
        const count = (x)=>{
            if (!Number.isSafeInteger(x) || x < 0) throw Error("BAD_ADMOB_SNAPSHOT");
            return x;
        };
        const micros = (x)=>{
            if (!Number.isSafeInteger(x) || x < 0 || x % 10000 !== 0) throw Error("BAD_ADMOB_SNAPSHOT");
            return x;
        };
        for (const d of [
            input.startDate,
            input.endDate
        ])if (!Number.isFinite(Date.parse(d)) || new Date(d).toISOString().slice(0, 10) !== d || d > input.observedAt.slice(0, 10)) throw Error("BAD_ADMOB_SNAPSHOT");
        const seen = new Set(), rows = input.rows.map((r)=>{
            if (typeof r.name !== "string" || !r.name.trim() || r.name.length > 200 || seen.has(r.name)) throw Error("BAD_ADMOB_SNAPSHOT");
            seen.add(r.name);
            const requests = count(r.requests), matchedRequests = count(r.matchedRequests), impressions = count(r.impressions), clicks = count(r.clicks);
            if (matchedRequests > requests) throw Error("BAD_ADMOB_SNAPSHOT");
            return {
                name: r.name,
                packageName: null,
                currency: "EUR",
                amountMicros: micros(r.amountMicros),
                requests,
                matchedRequests,
                impressions,
                clicks
            };
        });
        const total = micros(input.totalMicros);
        if (Math.abs(rows.reduce((n, r)=>n + r.amountMicros, 0) - total) > 10000 * Math.max(1, rows.length)) throw Error("BAD_ADMOB_SNAPSHOT");
        return {
            status: "ok",
            source: input.source,
            kind: "estimated",
            precision: "rounded-cents",
            currency: "EUR",
            period: input.endDate.slice(0, 7),
            startDate: input.startDate,
            endDate: input.endDate,
            asOf: input.observedAt,
            rows,
            totals: {
                EUR: total
            },
            inventory: []
        };
    }
    function parseAdMobTsv(tsv, meta) {
        if (typeof tsv !== "string" || tsv.length > 1000000) throw Error("REPORT_LIMIT");
        const lines = tsv.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
        const headers = (lines.shift() || "").split("\t");
        const names = [
            "App",
            "Geschätzte Einnahmen (EUR)",
            "Anfragen",
            "Anfragen mit Übereinstimmung",
            "Impressionen",
            "Klicks"
        ];
        const cols = names.map((n)=>headers.indexOf(n));
        if (cols.some((i)=>i < 0)) throw Error("REPORT_SCHEMA");
        const number = (v)=>{
            if (!/^\d+$/.test(v)) throw Error("REPORT_SCHEMA");
            return Number(v);
        };
        const money = (v)=>{
            if (!/^\d+,\d{2}$/.test(v)) throw Error("REPORT_SCHEMA");
            return Number(v.replace(",", "")) * 10000;
        };
        const rows = lines.map((line)=>{
            const cells = line.split("\t");
            if (cells.length !== headers.length) throw Error("REPORT_SCHEMA");
            const [name, amount, requests, matchedRequests, impressions, clicks] = cols.map((i)=>cells[i]);
            return {
                name,
                amountMicros: money(amount),
                requests: number(requests),
                matchedRequests: number(matchedRequests),
                impressions: number(impressions),
                clicks: number(clicks)
            };
        });
        return parseAdMobSnapshot({
            ...meta,
            rows
        });
    }
    const monthOf = (d)=>d.toISOString().slice(0, 7);
    let commerceCache = null;
    let commercePending = null;
    let adsCache = null;
    let adsPending = null;
    async function getAdsSummary(env) {
        if (adsCache && adsCache.expires > Date.now()) return adsCache.data;
        if (adsPending) return adsPending;
        adsPending = (async ()=>{
            try {
                const live = await fetchAdsSummary(env);
                if (live.status !== "unavailable") return live;
            } catch  {}
            const raw = await env.METRICS_KV?.get("admob_summary_v1");
            if (raw) {
                try {
                    const saved = JSON.parse(raw);
                    return {
                        ...saved,
                        status: saved.period === monthOf(new Date()) ? "ok" : "partial"
                    };
                } catch  {}
            }
            return {
                status: "unavailable",
                reason: "AdMob-Lesezugang und privater Export fehlen"
            };
        })();
        try {
            const data = await adsPending;
            adsCache = {
                expires: Date.now() + 15 * 60 * 1000,
                data
            };
            return data;
        } finally{
            adsPending = null;
        }
    }
    async function fetchAdsSummary(env) {
        const token = await getAdMobAccessToken(env);
        if (!token || !env.ADMOB_PUBLISHER_ID) return {
            status: "unavailable",
            reason: "AdMob-Lesezugang nicht bestätigt"
        };
        const root = "https://admob.googleapis.com/v1/accounts/" + encodeURIComponent(env.ADMOB_PUBLISHER_ID.replace(/^accounts\//, ""));
        const headers = {
            Authorization: "Bearer " + token
        };
        const apps = [];
        let next = "";
        do {
            const url = new URL(root + "/apps");
            url.searchParams.set("pageSize", "100");
            if (next) url.searchParams.set("pageToken", next);
            const res = await fetch(url, {
                headers
            });
            if (!res.ok) throw Error("ADMOB_APPS");
            const payload = await res.json();
            apps.push(...payload.apps || []);
            next = payload.nextPageToken || "";
            if (apps.length > 500) throw Error("ADMOB_LIMIT");
        }while (next)
        const pacific = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Los_Angeles',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).formatToParts(new Date());
        const get = (k)=>Number(pacific.find((x)=>x.type === k)?.value);
        const end = new Date(Date.UTC(get('year'), get('month') - 1, get('day')));
        const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
        const parts = (d)=>({
                year: d.getUTCFullYear(),
                month: d.getUTCMonth() + 1,
                day: d.getUTCDate()
            });
        const res = await fetch(root + "/networkReport:generate", {
            method: "POST",
            headers: {
                ...headers,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                reportSpec: {
                    dateRange: {
                        startDate: parts(start),
                        endDate: parts(end)
                    },
                    dimensions: [
                        "APP"
                    ],
                    metrics: [
                        "ESTIMATED_EARNINGS",
                        "IMPRESSIONS",
                        "CLICKS",
                        "AD_REQUESTS",
                        "MATCHED_REQUESTS"
                    ],
                    localizationSettings: {
                        currencyCode: "EUR",
                        languageCode: "de-DE"
                    }
                }
            })
        });
        if (!res.ok) throw Error("ADMOB_REPORT");
        const data = aggregateAds(await res.json(), apps);
        const existing = new Set(data.rows.map((r)=>r.admobAppId));
        const inventory = apps.filter((a)=>a.platform === "ANDROID").map((a)=>({
                admobAppId: a.appId,
                packageName: a.linkedAppInfo?.appStoreId || null,
                name: a.linkedAppInfo?.displayName || a.manualAppInfo?.displayName || a.appId,
                approvalState: a.appApprovalState || null,
                reportRow: existing.has(a.appId)
            }));
        return {
            ...data,
            period: monthOf(end),
            startDate: start.toISOString().slice(0, 10),
            endDate: end.toISOString().slice(0, 10),
            asOf: new Date().toISOString(),
            totals: totalsByCurrency(data.rows),
            inventory,
            source: "AdMob Network Report",
            kind: "estimated"
        };
    }
    async function getPlaySummary(env, kind, period) {
        if (!env.GOOGLE_SERVICE_ACCOUNT_JSON || !env.PLAY_GCS_BUCKET) return {
            status: "unavailable",
            reason: "Play-Lesezugang fehlt",
            period
        };
        const token = await getGoogleAccessToken(JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON));
        const suffix = period.replace("-", "");
        const prefix = kind === "gross" ? "sales/salesreport_" + suffix : "earnings/earnings_" + suffix;
        const list = new URL("https://storage.googleapis.com/storage/v1/b/" + encodeURIComponent(env.PLAY_GCS_BUCKET) + "/o");
        list.searchParams.set("prefix", prefix);
        list.searchParams.set("fields", "items(name,size,updated),nextPageToken");
        const headers = {
            Authorization: "Bearer " + token
        };
        const res = await fetch(list, {
            headers
        });
        if (!res.ok) return {
            status: "unavailable",
            reason: "Play-Finanzberichte nicht lesbar",
            period
        };
        const body = await res.json();
        if (body.nextPageToken) throw Error("REPORT_LIMIT");
        const items = (body.items || []).filter((x)=>x.name === prefix + ".zip");
        if (items.length !== 1) return {
            status: "unavailable",
            reason: "Monatsreport noch nicht vorhanden oder nicht eindeutig",
            period
        };
        if (Number(items[0].size) > 8 * 1024 * 1024) throw Error("ZIP_LIMIT");
        const file = await fetch("https://storage.googleapis.com/storage/v1/b/" + encodeURIComponent(env.PLAY_GCS_BUCKET) + "/o/" + encodeURIComponent(items[0].name) + "?alt=media", {
            headers
        });
        if (!file.ok) throw Error("PLAY_READ");
        const result = aggregatePlay(await readReportZip(await boundedRead(file)), kind);
        return {
            ...result,
            status: (body.items || []).length === 1 && result.unclassified === 0 ? "ok" : "partial",
            period,
            source: kind === "gross" ? "Google Play Estimated Sales" : "Google Play Earnings Report",
            kind,
            asOf: items[0].updated || null,
            totals: totalsByCurrency(result.rows)
        };
    }
    async function getCommerce(env) {
        if (commerceCache && commerceCache.expires > Date.now()) return commerceCache.data;
        if (commercePending) return commercePending;
        commercePending = (async ()=>{
            const now = new Date(), current = monthOf(now), previous = monthOf(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)));
            const safe = (p, reason)=>p.catch(()=>({
                        status: "unavailable",
                        reason
                    }));
            const [admob, playGross, playNet] = await Promise.all([
                safe(getAdsSummary(env), "AdMob-Bericht nicht verfügbar"),
                safe(getPlaySummary(env, "gross", current), "Aktueller Play-Umsatzbericht nicht verfügbar"),
                safe(getPlaySummary(env, "net", previous), "Play-Abrechnungsbericht nicht verfügbar")
            ]);
            const data = {
                asOf: now.toISOString(),
                admob,
                playGross,
                playNet
            };
            commerceCache = {
                expires: Date.now() + 15 * 60 * 1000,
                data
            };
            return data;
        })();
        try {
            return await commercePending;
        } finally{
            commercePending = null;
        }
    }
    const precedingFetch = index_default.fetch.bind(index_default);
    index_default.fetch = async (request, env, ctx)=>{
        if (request.method === "OPTIONS") return precedingFetch(request, env, ctx);
        const url = new URL(request.url);
        if (url.pathname === "/revenue-summary" || url.pathname === "/social-summary" || url.pathname === "/admob-snapshot") {
            if (!await isAuthorizedRequest(request, env)) return jsonResponse({
                error: "UNAUTHORIZED"
            }, request, 403);
            if (url.pathname === "/admob-snapshot") {
                if (!env.METRICS_KV) return jsonResponse({
                    status: "unavailable"
                }, request, 503);
                if (request.method !== "POST") return jsonResponse({
                    error: "METHOD"
                }, request, 405);
                try {
                    const body = JSON.parse(new TextDecoder().decode(await boundedRead(new Response(request.body, {
                        headers: request.headers
                    }), 131072)));
                    const data = parseAdMobSnapshot(body);
                    const oldRaw = await env.METRICS_KV.get("admob_summary_v1");
                    if (oldRaw && Date.parse(JSON.parse(oldRaw).asOf) > Date.parse(data.asOf)) return jsonResponse({
                        error: "STALE_SNAPSHOT"
                    }, request, 409);
                    await env.METRICS_KV.put("admob_summary_v1", JSON.stringify(data));
                    commerceCache = null;
                    adsCache = null;
                    return jsonResponse({
                        status: "ok",
                        asOf: data.asOf,
                        rowCount: data.rows.length
                    }, request);
                } catch  {
                    return jsonResponse({
                        error: "BAD_SNAPSHOT"
                    }, request, 400);
                }
            }
            if (url.pathname === "/revenue-summary") {
                if (request.method !== "GET") return jsonResponse({
                    error: "METHOD"
                }, request, 405);
                return jsonResponse(await getCommerce(env), request);
            }
            if (!env.METRICS_KV) return jsonResponse({
                status: "unavailable",
                platforms: []
            }, request);
            if (request.method === "GET") {
                const raw = await env.METRICS_KV.get("social_summary_v1");
                return jsonResponse(raw ? JSON.parse(raw) : {
                    status: "unavailable",
                    platforms: []
                }, request);
            }
            if (request.method !== "POST") return jsonResponse({
                error: "METHOD"
            }, request, 405);
            try {
                const body = JSON.parse(new TextDecoder().decode(await boundedRead(new Response(request.body, {
                    headers: request.headers
                }), 16384)));
                const platforms = parseSocialSnapshot(body);
                const oldRaw = await env.METRICS_KV.get("social_summary_v1");
                const old = oldRaw ? JSON.parse(oldRaw) : {
                    platforms: []
                };
                const merged = new Map((old.platforms || []).map((p)=>[
                        p.platform,
                        p
                    ]));
                for (const p of platforms){
                    const prev = merged.get(p.platform);
                    if (!prev || Date.parse(p.observedAt) >= Date.parse(prev.observedAt)) merged.set(p.platform, p);
                }
                const data = {
                    status: "ok",
                    asOf: new Date().toISOString(),
                    platforms: [
                        ...merged.values()
                    ]
                };
                await env.METRICS_KV.put("social_summary_v1", JSON.stringify(data));
                return jsonResponse(data, request);
            } catch  {
                return jsonResponse({
                    error: "BAD_SNAPSHOT"
                }, request, 400);
            }
        }
        return precedingFetch(request, env, ctx);
    };
})();
