// Read-only Play install metrics. No credentials or external calls in this module.
export const INSTALL_METRIC_VERSION = 3;
export const INSTALL_LIMITS = Object.freeze({
  requests: 5, pages: 2, csvs: 3, bytes: 48000, listingBytes: 16000,
  csvBytes: 12000, parseChars: 24000, listingItems: 80, cacheBytes: 64000, cacheOps: 6, cacheTotalBytes: 96000,
  maxCatalogObjects: 1500, maxAppMonths: 360, deadlineMs: 12000
});
export class InstallBudgetExceeded extends Error {
  constructor(reason) { super(reason); this.name = "InstallBudgetExceeded"; }
}
export function createInstallBudget(limits = INSTALL_LIMITS, now = () => Date.now()) {
  const started = now();
  const used = { requests:0, pages:0, csvs:0, bytes:0, parseChars:0, cacheOps:0, cacheBytes:0 };
  return {
    used, limits,
    remainingMs() { return Math.max(0, limits.deadlineMs - (now()-started)); },
    can(kind) { return this.remainingMs()>0 && used.requests<limits.requests &&
      (kind==="page"?used.pages<limits.pages:used.csvs<limits.csvs); },
    take(kind) {
      if (!this.can(kind)) throw new InstallBudgetExceeded("request budget");
      used.requests++; used[kind==="page"?"pages":"csvs"]++;
    },
    bytes(count) {
      if (!Number.isSafeInteger(count) || count<0 || used.bytes+count>limits.bytes)
        throw new InstallBudgetExceeded("byte budget");
      used.bytes+=count;
    },
    cacheOp() {
      if(used.cacheOps>=limits.cacheOps||this.remainingMs()<=0)throw new InstallBudgetExceeded("cache operation budget");
      used.cacheOps++;
    },
    cacheBytes(count) {
      if(!Number.isSafeInteger(count)||count<0||count>limits.cacheBytes||used.cacheBytes+count>limits.cacheTotalBytes)
        throw new InstallBudgetExceeded("cache byte budget");
      used.cacheBytes+=count;
    },
    parse(chars) {
      if (this.remainingMs()<=0 || used.parseChars+chars>limits.parseChars)
        throw new InstallBudgetExceeded("parse budget");
      used.parseChars+=chars;
    }
  };
}
export async function boundedResponseBytes(response, cap, budget) {
  const declared=Number(response.headers.get("content-length"));
  const remaining=Math.min(cap,budget.limits.bytes-budget.used.bytes);
  if (remaining<=0 || (Number.isFinite(declared)&&declared>remaining)) {
    await response.body?.cancel().catch(()=>{});
    if (remaining<cap && declared<=cap) throw new InstallBudgetExceeded("remaining byte budget");
    throw new Error("response exceeds byte cap");
  }
  if (!response.body) throw new Error("Missing response body");
  const reader=response.body.getReader(), chunks=[];
  let size=0;
  try {
    while (true) {
      if (budget.remainingMs()<=0) throw new InstallBudgetExceeded("response deadline");
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      // Count all received bytes (up to cap), then abort immediately on an overrun.
      if(size>remaining) {
        budget.bytes(Math.max(0,remaining-(size-value.byteLength)));
        if(remaining<cap && size<=cap)throw new InstallBudgetExceeded("remaining byte budget");
        throw new Error("response exceeds byte cap");
      }
      budget.bytes(value.byteLength);chunks.push(value);
    }
  } catch(e) { await reader.cancel().catch(()=>{}); throw e; }
  const bytes=new Uint8Array(size);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  return bytes.buffer;
}
export function parseCsv(text) {
  const rows=[]; let row=[],cell="",quoted=false;
  const source=text.replace(/^\uFEFF/,"");
  for(let i=0;i<source.length;i++){
    const ch=source[i];
    if(ch==='"'){
      if(quoted&&source[i+1]==='"'){cell+='"';i++;}
      else if(quoted)quoted=false;
      else if(cell==="")quoted=true;
      else throw new Error("Malformed CSV quote");
    }else if(!quoted&&ch===","){row.push(cell);cell="";}
    else if(!quoted&&(ch==="\r"||ch==="\n")){
      if(ch==="\r"&&source[i+1]==="\n")i++;
      row.push(cell);if(row.some(v=>v.trim()!==""))rows.push(row);
      row=[];cell="";
    }else cell+=ch;
  }
  if(quoted)throw new Error("Unterminated CSV quote");
  row.push(cell);if(row.some(v=>v.trim()!==""))rows.push(row);
  return rows;
}
export function decodeCsv(buffer){
  const b=new Uint8Array(buffer);
  return new TextDecoder(b[0]===255&&b[1]===254?"utf-16le":b[0]===254&&b[1]===255?"utf-16be":"utf-8").decode(buffer);
}
function norm(s){return s.trim().toLowerCase().replace(/\s+/g," ");}
export function numberOrNull(raw){
  if(typeof raw!=="string"||!/^\d+$/.test(raw.trim()))return null;
  const n=Number(raw.trim());return Number.isSafeInteger(n)?n:null;
}
const HEADERS={userTotal:["total user installs"],deviceTotal:["total device installs"],active:["installs on active devices","active device installs","active installs"],dailyDevices:["daily device installs"],dailyUsers:["daily user installs"],dailyUninstalls:["daily device uninstalls"],dailyUpgrades:["daily device upgrades"],installEvents:["install events"],uninstallEvents:["uninstall events"],updateEvents:["update events"]};
export function parseOverview(text,pkg,month){
  const rows=parseCsv(text);
  if(rows.length<2||rows.length>32)throw new Error("Invalid monthly row count");
  const headers=rows[0].map(norm),dateCol=headers.indexOf("date"),pkgCol=headers.indexOf("package name");
  if(dateCol<0||pkgCol<0||new Set(headers).size!==headers.length)throw new Error("Invalid report headers");
  const idx=Object.fromEntries(Object.entries(HEADERS).map(([field,names])=>[field,names.map(n=>headers.indexOf(n)).find(n=>n>=0)??-1]));
  const dates=new Set();
  return rows.slice(1).map(row=>{
    const d=row[dateCol]?.trim();
    if(row.length!==headers.length||row[pkgCol]?.trim()!==pkg||!/^\d{4}-\d{2}-\d{2}$/.test(d||"")||
      !Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d||d.slice(0,7).replace("-","")!==month||dates.has(d))
      throw new Error("Invalid or duplicate report row");
    dates.add(d);
    return {date:d,...Object.fromEntries(Object.entries(idx).map(([field,col])=>[field,col<0?null:numberOrNull(row[col])]))};
  }).sort((a,b)=>a.date.localeCompare(b.date));
}
// Resumable GCS listing. Keep only the relevant small catalog; never label a partial scan complete.
// A bad/repeating cursor, excessive objects or provider failure returns explicit partial and a
// backoff. On next normal request a valid cursor resumes, without automatic polling.
export async function scanGcsObjects({fetchPage,state={},budget,keep=()=>true,now=Date.now(),refreshMs=3600000}){
  let items=new Map(), token="", seen=[], complete=false, reason=null, pageSize=budget.limits.listingItems, cursorFailures=0;
  if(state.complete && now-(state.finishedAt||0)<refreshMs)
    return {objects:state.objects||[],state,complete:true,reason:null,cached:true};
  if(!state.complete && state.startedAt && now-state.startedAt<86400000){
    items=new Map((state.objects||[]).map(o=>[o.name,o]));token=state.nextPageToken||"";seen=state.seen||[];
    pageSize=Math.min(budget.limits.listingItems,Math.max(5,Number(state.pageSize)||budget.limits.listingItems));cursorFailures=Number(state.cursorFailures)||0;
    if(state.retryAt>now)return {objects:[...items.values()],state,complete:false,reason:state.reason||"listing_backoff"};
  }else state={};
  const startedAt=state.startedAt||now;
  let retryAt=0;
  while(budget.can("page")){
    if(seen.includes(token)){reason="repeated_cursor";retryAt=now+3600000;break;}
    try{
      budget.take("page");
      const page=await fetchPage(token,pageSize);
      if(!page||typeof page!=="object"||(page.items!==undefined&&!Array.isArray(page.items))||
          (page.items||[]).length>pageSize)throw new Error("Invalid GCS page");
      const result=new Map(items);
      for(const item of page.items||[]){
        if(typeof item.name!=="string"||item.name.length>360)throw new Error("Invalid GCS object");
        if(keep(item.name))result.set(item.name,{name:item.name,generation:typeof item.generation==="string"?item.generation:null,size:typeof item.size==="string"&&/^\d+$/.test(item.size)?Number(item.size):null});
      }
      if(result.size>budget.limits.maxCatalogObjects){reason="catalog_too_large";retryAt=now+3600000;break;}
      const nextToken=page.nextPageToken||"";
      if(typeof nextToken!=="string"||nextToken.length>2048)throw new Error("Invalid GCS cursor");
      items=result;seen.push(token);token=nextToken;cursorFailures=0;
      if(!token){complete=true;break;}
      // Bound the cursor history; do not loop through an unexpectedly huge catalog.
      if(seen.length>=256){reason="catalog_page_limit";retryAt=now+3600000;break;}
    }catch(e){
      reason=e instanceof InstallBudgetExceeded?"listing_budget":"listing_error";
      // Oversize page: retry the exact cursor at a smaller page size after backoff.
      // No skipping the failed page; if the provider refuses it totals stay unknown.
      if(/exceeds byte cap|Invalid GCS page/.test(String(e?.message||"")) && pageSize>5){
        pageSize=Math.max(5,Math.floor(pageSize/2));reason="listing_page_reduced";cursorFailures=0;
      }else if(reason==="listing_error")cursorFailures++;
      retryAt=now+(cursorFailures>=2?86400000:900000);
      break;
    }
  }
  if(!complete&&!reason)reason="listing_budget";
  const objects=[...items.values()].sort((a,b)=>a.name.localeCompare(b.name));
  const next={objects,nextPageToken:token,seen,complete,startedAt,finishedAt:complete?now:0,reason,retryAt,pageSize,cursorFailures};
  return {objects,state:next,complete,reason};
}
// Compatibility for callers needing a single complete result; still strictly bounded.
export async function listAllGcsObjects(fetchPage) {
  const budget=createInstallBudget({...INSTALL_LIMITS,pages:8,requests:8});
  const result=await scanGcsObjects({fetchPage,budget});
  if(!result.complete)throw Error(result.reason);return result.objects;
}
function consecutiveMonths(months){
  return months.every((m,i)=>!i||Number(m)===(Number(months[i-1].slice(4))===12?(Number(months[i-1].slice(0,4))+1)*100+1:Number(months[i-1])+1));
}
function consecutiveDays(rows){return rows.every((r,i)=>!i||Date.parse(r.date)-Date.parse(rows[i-1].date)===86400000);}
function sumRows(rows,field){
  if(!rows.length||rows.some(r=>!Number.isSafeInteger(r[field])))return null;
  const n=rows.reduce((s,r)=>s+r[field],0);return Number.isSafeInteger(n)?n:null;
}
function summarizeRows(rows){
  return {from:rows[0].date,to:rows.at(-1).date,continuous:consecutiveDays(rows),
    dailyDevices:sumRows(rows,"dailyDevices"),dailyUsers:sumRows(rows,"dailyUsers"),installEvents:sumRows(rows,"installEvents"),
    last:rows.at(-1),trend:rows.slice(-14).map(r=>({date:r.date,dailyDevices:r.dailyDevices}))};
}
function sumReports(reports,field,complete){
  if(!complete||reports.some(r=>!Number.isSafeInteger(r[field])))return null;
  const n=reports.reduce((s,r)=>s+r[field],0);return Number.isSafeInteger(n)?n:null;
}
export function unknownInstallStats(){
  return {installMetricVersion:INSTALL_METRIC_VERSION,totalDownloads:null,reportedDeviceInstalls:null,reportedUserInstalls:null,reportedInstallEvents:null,cumulativeUserInstalls:null,cumulativeDeviceInstalls:null,activeInstalls:null,dailyInstalls:null,dailyUninstalls:null,dailyUpgrades:null,installEvents:null,uninstallEvents:null,updateEvents:null,trend14d:[],
    installCoverage:{complete:false,listingComplete:false,monthsListed:0,monthsRead:0,failedMonths:0,from:null,to:null,missingMonths:false,reason:"unavailable"}};
}
/** Progress bounded by shared request budget; tombstones prevent old errors starving newer months. */
export async function scanInstallHistory({objects,expectedPackage,state={},fetchReport,budget,readBudget=3,listingComplete=true,listingReason=null,now=Date.now()}){
  const prefix="stats/installs/installs_"+expectedPackage+"_";
  const files=objects.filter(o=>o.name.startsWith(prefix)&&/^\d{6}_overview\.csv$/.test(o.name.slice(prefix.length)))
    .map(o=>({...o,month:o.name.slice(prefix.length,prefix.length+6)})).sort((a,b)=>a.month.localeCompare(b.month));
  const metrics=unknownInstallStats();
  if(!listingComplete){metrics.installCoverage={...metrics.installCoverage,monthsListed:files.length,reason:listingReason||"listing_partial"};return {metrics,state,failures:[]};}
  if(files.length>INSTALL_LIMITS.maxAppMonths){metrics.installCoverage.reason="history_too_large";return {metrics,state:{},failures:[]};}
  const next=Object.create(null);
  const recentNames=new Set(files.slice(-2).map(f=>f.name));
  for(const f of files){
    const c=state[f.name];
    const needsRecentDetail=recentNames.has(f.name);
    if(c?.generation===f.generation&&((f.generation&&c.summary&&(!needsRecentDetail||c.summary.last))||c.error))next[f.name]=c;
  }
  const pending=files.filter(f=>!next[f.name]);
  // Newest first for current metrics, then previously untouched files; retry at most twice
  // only after a backoff and only once untouched files have had a chance.
  if(pending.length&&pending.at(-1).name===files.at(-1)?.name)pending.unshift(pending.pop());
  const retries=files.filter(f=>next[f.name]?.error&&next[f.name].attempts<2&&now>=next[f.name].retryAt);
  const failures=[];
  for(const f of [...pending,...retries].slice(0,readBudget)){
    if(budget&&!budget.can("csv"))break;
    try{
      if(!f.generation)throw new Error("Missing GCS generation");
      if(Number.isFinite(f.size)&&f.size>INSTALL_LIMITS.csvBytes)throw new Error("CSV metadata size exceeds cap");
      const text=await fetchReport(f.name);
      if(budget)budget.parse(text.length);
      const summary=summarizeRows(parseOverview(text,expectedPackage,f.month));
      next[f.name]={generation:f.generation,summary};
    }catch(e){
      if(e instanceof InstallBudgetExceeded)break;
      const attempts=(next[f.name]?.attempts||0)+1;
      next[f.name]={generation:f.generation,error:true,attempts,retryAt:now+3600000};
      failures.push(f.name);
    }
  }
  const read=files.filter(f=>next[f.name]?.summary);
  const reports=read.map(f=>next[f.name].summary);
  const failedMonths=files.filter(f=>next[f.name]?.error).length;
  const completeMonths=files.length>0&&consecutiveMonths(files.map(f=>f.month));
  const continuous=reports.every((r,i)=>r.continuous&&(!i||Date.parse(r.from)-Date.parse(reports[i-1].to)===86400000));
  const complete=listingComplete&&files.length>0&&read.length===files.length&&completeMonths&&continuous;
  const latest=listingComplete&&files.length?next[files.at(-1).name]?.summary?.last:null;
  metrics.installCoverage={complete,listingComplete,monthsListed:files.length,monthsRead:read.length,failedMonths,
    from:reports[0]?.from??null,to:reports.at(-1)?.to??null,missingMonths:files.length>0&&!completeMonths,
    reason:complete?null:(!listingComplete?listingReason||"listing_partial":failedMonths?"report_failed":!completeMonths||!continuous?"report_gap":"history_partial")};
  metrics.reportedDeviceInstalls=sumReports(reports,"dailyDevices",complete);
  metrics.reportedUserInstalls=sumReports(reports,"dailyUsers",complete);
  metrics.reportedInstallEvents=sumReports(reports,"installEvents",complete);
  metrics.totalDownloads=metrics.reportedDeviceInstalls;
  if(latest){
    metrics.cumulativeUserInstalls=latest.userTotal;metrics.cumulativeDeviceInstalls=latest.deviceTotal;
    metrics.activeInstalls=latest.active;metrics.dailyInstalls=latest.dailyDevices;metrics.dailyUninstalls=latest.dailyUninstalls;
    metrics.dailyUpgrades=latest.dailyUpgrades;metrics.installEvents=latest.installEvents;metrics.uninstallEvents=latest.uninstallEvents;metrics.updateEvents=latest.updateEvents;
    const period=reports.slice(-2).flatMap(r=>r.trend||[]).slice(-14);
    if(period.length&&period.at(-1).date===latest.date&&period.every(r=>r.dailyDevices!==null)&&consecutiveDays(period))
      metrics.trend14d=period.map(r=>r.dailyDevices);
  }
  // Retain only the newest two months' day-level information, since older
  // monthly sums and boundaries are sufficient for complete history totals.
  for(const f of files.slice(0,-2)){
    const c=next[f.name];
    if(c?.summary){const {last,trend,...compact}=c.summary;next[f.name]={...c,summary:compact};}
  }
  return {metrics,state:next,failures};
}

export function parseCountrySummary(text,pkg,month){
  const unavailable=reason=>({rows:[],coverage:{complete:false,month,reason,from:null,to:null,scope:"latest_available_month"}});
  try{
    const rows=parseCsv(text);
    if(rows.length<2)return unavailable("no_country_rows");
    const headers=rows[0].map(norm),dateIdx=headers.indexOf("date"),pkgIdx=headers.indexOf("package name"),countryIdx=headers.indexOf("country"),dailyIdx=headers.indexOf("daily device installs"),activeIdx=headers.indexOf("installs on active devices");
    if([dateIdx,pkgIdx,countryIdx,dailyIdx].some(i=>i<0)||new Set(headers).size!==headers.length)return unavailable("country_schema");
    const totals=new Map(),seen=new Set(),dateSet=new Set();
    for(const row of rows.slice(1)){
      const country=row[countryIdx]?.trim(),date=row[dateIdx]?.trim(),dl=numberOrNull(row[dailyIdx]);
      if(row.length!==headers.length||row[pkgIdx]?.trim()!==pkg||!country||!date||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||
        date.slice(0,7).replace("-","")!==month||dl===null)return unavailable("country_partial_row");
      const id=date+":"+country;if(seen.has(id))return unavailable("country_duplicate_row");
      seen.add(id);dateSet.add(date);
      const prev=totals.get(country)||{downloads:0,activeInstalls:null,date:""};
      const downloads=prev.downloads+dl;if(!Number.isSafeInteger(downloads))return unavailable("country_count_invalid");
      totals.set(country,{downloads,activeInstalls:date>prev.date&&activeIdx>=0?numberOrNull(row[activeIdx]):prev.activeInstalls,date:date>prev.date?date:prev.date});
    }
    const dates=[...dateSet].sort();
    if(!dates.every((x,i)=>!i||Date.parse(x)-Date.parse(dates[i-1])===86400000))return unavailable("country_report_gap");
    const ranked=[...totals.entries()].map(([country,v])=>({country,downloads:v.downloads,activeInstalls:v.activeInstalls}))
      .filter(v=>v.downloads>0).sort((a,b)=>b.downloads-a.downloads);
    return {rows:ranked.slice(0,15),coverage:{complete:true,month,reason:null,from:dates[0],to:dates.at(-1),scope:"latest_available_month",top15Only:ranked.length>15}};
  }catch{return unavailable("country_report_invalid");}
}
