
// Review dashboard: leave all existing deployed routes unchanged.
                                                                              
                                                                                       
                  
                                                                
                                                                        
                                                                                       
                                                       
  

const reviewSummaryCache = new Map                                          ();
const REVIEW_RULES                                              = [
  ["Abstürze & Hänger", "issue", /\b(?:crash\w*|freez\w*|absturz|abstürz\w*|stürzt\s+ab|friert\s+ein|hängt)\b/iu],
  ["Werbung", "issue", /(?:too many ads|too much advertising|too much ads|zu viel(?:e)? werbung|zu viele anzeigen|nervige werbung|annoying ads)/iu],
  ["Tempo & Leistung", "issue", /(?:\bslow\b|\blag(?:gy|s)?\b|langsam|ruckelt|lädt (?:nicht|zu lange))/iu],
  ["Fehler & Bedienprobleme", "issue", /(?:does not work|doesn.t work|not working|funktioniert nicht|klappt nicht|[a-z] bug\b|\bbug[s]?\b)/iu],
  ["Einfache Bedienung", "praise", /(?:easy to use|user.friendl\w*|intu(itiv|itive)|einfach zu bedienen|leicht zu bedienen|übersichtlich)/iu],
  ["Design & Optik", "praise", /(?:beautiful|looks great|nice design|great graphics|schönes design|schön gestaltet|tolle grafik|gute grafik)/iu],
  ["Spaß & Spielgefühl", "praise", /(?:fun to play|really fun|enjoyable|macht spaß|viel spaß|unterhaltsam)/iu],
  ["Nutzwert", "praise", /(?:very useful|helpful|really useful|hilfreich|praktisch|sehr nützlich)/iu],
];

function classifyReview(text        , stars        )                {
  return REVIEW_RULES.filter(([, kind, re]) =>
    (kind === "issue" ? stars <= 3 : stars >= 4) && re.test(text)
  ).map(([label, kind]) => ({label, kind, count: 1}));
}

function reviewCsv(text        )             {
  const rows             = [];
  let row           = [], cell = "", quoted = false;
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

function readReviewExport(bytes            , pkg        , file        , rows                        )          {
  const decoder = bytes[0] === 255 && bytes[1] === 254 || bytes[1] === 0
    ? "utf-16le" : bytes[0] === 254 && bytes[1] === 255 || bytes[0] === 0 ? "utf-16be" : "utf-8";
  const [header, ...data] = reviewCsv(new TextDecoder(decoder).decode(bytes));
  if (!header) return false;
  const names = header.map((v) => v.trim().toLowerCase());
  const col = (name        ) => names.indexOf(name.toLowerCase());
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

function reviewResult(packageName        , scope                    , status                     , rows                        )            {
  const stars                         = {"1":0,"2":0,"3":0,"4":0,"5":0};
  const themes = new Map                     ();
  let sum = 0, from                = null, to                = null;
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

async function fetchReviewReportFiles(token        , bucket        , pkg        ) {
  const prefix = "reviews/reviews_" + pkg + "_";
  const url = new URL("https://storage.googleapis.com/storage/v1/b/" + encodeURIComponent(bucket) + "/o");
  url.searchParams.set("prefix", prefix);
  url.searchParams.set("fields", "nextPageToken,items(name,size)");
  url.searchParams.set("maxResults", "1000");
  const res = await fetch(url, {headers:{Authorization:"Bearer " + token}});
  if (!res.ok) throw new Error("review exports unavailable");
  const data = await res.json()                                                                  ;
  const files = (data.items || []).filter(f=>f.name.startsWith(prefix) && /^\d{6}\.csv$/.test(f.name.slice(prefix.length)))
    .sort((a,b)=>b.name.localeCompare(a.name));
  return {files, incomplete:!!data.nextPageToken};
}

async function recentReviewSummary(token        , pkg        )                     {
  const rows = new Map                   ();
  const url = new URL("https://androidpublisher.googleapis.com/androidpublisher/v3/applications/" + encodeURIComponent(pkg) + "/reviews");
  url.searchParams.set("maxResults","100");
  try {
    let next                    ;
    for (let page=0;page<2;page++) {
    if (next) url.searchParams.set("token",next);
    const res = await fetch(url, {headers:{Authorization:"Bearer " + token}});
    if (!res.ok) throw new Error("recent reviews unavailable");
    const result = await res.json()                                                                 
                                                                                                                                       
       ;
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

async function handleReviewSummary(request         , env     , url     )                    {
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
    const token = await getGoogleAccessToken(JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON)                     );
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
      const rows = new Map                   ();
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
    const ticks = apps.flatMap(a=>[a.from,a.to].filter((x)            =>x!==null)).sort();
    const body = {status:apps.every(a=>a.status==="unavailable")?"unavailable":apps.some(a=>a.status!=="ok")?"partial":"ok",
      source:"Google Play Console", from:ticks[0]??null,to:ticks.length?ticks[ticks.length-1]:null,
      fetchedAt:new Date().toISOString(),historyComplete:apps.every(a=>a.historyComplete),apps};
    if (body.status==="ok") {
      if (reviewSummaryCache.size >= 64) reviewSummaryCache.delete(reviewSummaryCache.keys().next().value          );
      reviewSummaryCache.set(key,{until:Date.now()+15*60*1000,body});
    }
    return jsonResponse(body,request);
  } catch {
    return jsonResponse({status:"unavailable",error:"READ_FAILED"},request,502);
  }
}


const beforeReviewRoutes20261216 = index_default.fetch.bind(index_default);
index_default.fetch = async (request, env, ctx) => {
  const url = new URL(request.url);
  if (request.method !== "OPTIONS" && url.pathname === "/reviews-summary") return handleReviewSummary(request, env, url);
  return beforeReviewRoutes20261216(request, env, ctx);
};
