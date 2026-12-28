import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseCsv, parseOverview, decodeCsv, listAllGcsObjects, scanInstallHistory, numberOrNull, scanGcsObjects, parseCountrySummary, createInstallBudget, boundedResponseBytes, INSTALL_LIMITS, InstallBudgetExceeded } from "../workers/play-metrics/src/install-metrics.mjs";

const pkg = "com.appsmakerdeluxe.callblockerplus";
const object = (month, generation="1") => ({ name: "stats/installs/installs_"+pkg+"_"+month+"_overview.csv", generation });
const header = "Date,Package Name,Total User Installs,Daily Device Installs,Daily User Installs,Installs on active devices,Uninstall Events,Install Events";
const row = (date, users, devices, dailyUsers, active, uninstalls, events) => [date,pkg,users,devices,dailyUsers,active,uninstalls,events].join(",");
const csv = (...rows) => [header,...rows].join("\r\n");

test("quoted fields, exact header matching including uninstall vs install, true zero and missing", ()=>{
  assert.deepEqual(parseCsv('"x","a,b","c""d"\r\n"z",,"0"'), [["x","a,b",'c"d'],["z","","0"]]);
  const rows = parseOverview(csv(row("2026-12-01",0,0,"",5,14,2)),pkg,"202612");
  assert.equal(rows[0].userTotal,0);
  assert.equal(rows[0].dailyDevices,0);
  assert.equal(rows[0].dailyUsers,null);
  assert.equal(rows[0].active,5);
  assert.equal(rows[0].uninstallEvents,14);
  assert.equal(rows[0].installEvents,2);
  assert.equal(numberOrNull(" "),null);
  assert.equal(numberOrNull("-1"),null);
  assert.equal(numberOrNull("NA"),null);
  assert.equal(numberOrNull("0"),0);
  let b=Buffer.from("\uFEFF"+csv(row("2026-12-01",0,0,0,0,0,0)),"utf16le");
  assert.match(decodeCsv(b),/Total User Installs/);
});

test("strict expected package/month and duplicate dates", ()=>{
  const one=row("2026-12-01",0,0,0,0,0,0);
  assert.throws(()=>parseOverview(csv(one,one),pkg,"202612"));
  assert.throws(()=>parseOverview(csv(one),pkg,"202611"));
  assert.throws(()=>parseOverview(csv(one),"other","202612"));
});

test("pagination all pages, dedup and failure are not represented as a successful partial result", async()=>{
  const seen=[];
  const files=await listAllGcsObjects(async token=>{
    seen.push(token);
    if (!token) return {items:[object("202401")],nextPageToken:"next"};
    if (token==="next") return {items:[object("202401"),object("202402")],nextPageToken:"last"};
    return {items:[object("202403")]};
  });
  assert.equal(files.length,3);
  assert.deepEqual(seen,["","next","last"]);
  await assert.rejects(listAllGcsObjects(async()=>({nextPageToken:"loop",items:[]})));
  await assert.rejects(listAllGcsObjects(async t=>{if(t)throw Error("403");return{items:[object("202401")],nextPageToken:"n"};}));
});

test("old 1,611 device installs from 15 complete months, no mixing of users/events, progressive cache", async()=>{
  const dates=[];
  for(let d=new Date("2025-01-01T00:00:00Z"); d<=new Date("2026-03-31T00:00:00Z");d.setUTCDate(d.getUTCDate()+1)) dates.push(d.toISOString().slice(0,10));
  const map=new Map();
  for(const [i,date] of dates.entries()){
    const month=date.slice(0,7).replace("-","");
    const f=object(month);
    if(!map.has(f.name))map.set(f.name,[]);
    map.get(f.name).push(row(date,0,i===0?1611:0,i===0?100:0,0,i===0?999:0,i===0?2000:0));
  }
  const objects=[...map.keys()].map(name=>({name,generation:"1"}));
  let calls=0;
  let state={};
  let result;
  const fetchReport=async name=>{calls++;return csv(...map.get(name));};
  for(let pass=0;pass<4;pass++){
    result=await scanInstallHistory({objects,expectedPackage:pkg,state,fetchReport,readBudget:4});
    state=result.state;
    if(pass<3)assert.equal(result.metrics.reportedDeviceInstalls,null);
  }
  assert.equal(calls,15);
  assert.equal(result.metrics.reportedDeviceInstalls,1611);
  assert.equal(result.metrics.totalDownloads,1611);
  assert.equal(result.metrics.reportedUserInstalls,100);
  assert.equal(result.metrics.reportedInstallEvents,2000);
  assert.equal(result.metrics.cumulativeUserInstalls,0);
  assert.equal(result.metrics.activeInstalls,0);
  assert.equal(result.metrics.installCoverage.complete,true);
  const cached=await scanInstallHistory({objects,expectedPackage:pkg,state,fetchReport,readBudget:4});
  assert.equal(calls,15);
  assert.equal(cached.metrics.reportedDeviceInstalls,1611);
  // Changed object generation gets exactly one fresh report.
  objects[0]={name:objects[0].name,generation:"2"};
  await scanInstallHistory({objects,expectedPackage:pkg,state,fetchReport,readBudget:4});
  assert.equal(calls,16);
});

test("blank metric, absent files, missing month/day and HTTP failure return unknown; actual zero stays zero", async()=>{
  const f=object("202612");
  const zero=await scanInstallHistory({objects:[f],expectedPackage:pkg,fetchReport:async()=>csv(row("2026-12-01",0,0,0,0,0,0))});
  assert.equal(zero.metrics.reportedDeviceInstalls,0);
  assert.equal(zero.metrics.reportedInstallEvents,0);
  const missing=await scanInstallHistory({objects:[f],expectedPackage:pkg,fetchReport:async()=>csv(row("2026-12-01",0,"",0,0,0,0))});
  assert.equal(missing.metrics.reportedDeviceInstalls,null);
  const empty=await scanInstallHistory({objects:[],expectedPackage:pkg,fetchReport:async()=>{throw Error("must not fetch");}});
  assert.equal(empty.metrics.reportedDeviceInstalls,null);
  const hole=await scanInstallHistory({objects:[object("202610"),f],expectedPackage:pkg,fetchReport:async name=>csv(row(name.includes("202610")?"2026-10-01":"2026-12-01",0,0,0,0,0,0))});
  assert.equal(hole.metrics.installCoverage.missingMonths,true);
  assert.equal(hole.metrics.reportedDeviceInstalls,null);
  const dayHole=await scanInstallHistory({objects:[f],expectedPackage:pkg,fetchReport:async()=>csv(row("2026-12-01",0,0,0,0,0,0),row("2026-12-03",0,0,0,0,0,0))});
  assert.equal(dayHole.metrics.reportedDeviceInstalls,null);
  const failed=await scanInstallHistory({objects:[f],expectedPackage:pkg,fetchReport:async()=>{throw Error("403");}});
  assert.equal(failed.metrics.reportedDeviceInstalls,null);
});

test("absent Daily Device Installs must not fall back to user or uninstall event columns", async()=>{
  const result=await scanInstallHistory({objects:[object("202612")],expectedPackage:pkg,fetchReport:async()=>[
    "Date,Package Name,Daily User Installs,Uninstall Events",
    "2026-12-01,"+pkg+",12,99"
  ].join("\n")});
  assert.equal(result.metrics.reportedDeviceInstalls,null);
  assert.equal(result.metrics.reportedUserInstalls,12);
  assert.equal(result.metrics.installEvents,null);
  assert.equal(result.metrics.uninstallEvents,99);
});

test("dashboard v3 mirrors, never aggregates partial metrics or legacy snapshot values", ()=>{
  const pub=readFileSync(new URL("../public/app-metrics/index.html",import.meta.url),"utf8");
  const docs=readFileSync(new URL("../docs/app-metrics/index.html",import.meta.url),"utf8");
  assert.equal(pub,docs);
  const src=pub.slice(pub.indexOf("const installNumber"),pub.indexOf("function updateKpis()"));
  const helpers=new Function("const fmt=String;"+src+";return {completeMetricSum,fmtInstall,coverageLabel};")();
  assert.equal(helpers.completeMetricSum([{installMetricVersion:3,n:0},{installMetricVersion:3,n:4}],"n"),4);
  assert.equal(helpers.completeMetricSum([{installMetricVersion:3,n:0},{installMetricVersion:3,n:null}],"n"),null);
  assert.equal(helpers.completeMetricSum([{installMetricVersion:1,n:7}],"n"),null);
  assert.equal(helpers.fmtInstall(null),"Unbekannt");
  assert.equal(helpers.fmtInstall(0),"0");
  assert.match(helpers.coverageLabel({monthsRead:2,monthsListed:4,from:"2026-01-01",to:"2026-02-01",complete:false}),/unvollständig/);
  assert.match(pub,/data\.installMetricVersion === 3 \? data\.reportedDeviceInstalls/);
});

test("realistic bounded listing resumes at exact page token; no false complete",async()=>{
  const sizes=[];
  const now=100000;
  const pages=Array.from({length:3},(_,i)=>({items:Array.from({length:80},(_,n)=>({name:"stats/installs/installs_com.appsmakerdeluxe.example"+(i*80+n)+"_202612_overview.csv",generation:"1762345678123456",size:"10584"})),nextPageToken:i<2?"page-"+(i+1):""}));
  const calls=[];
  const page=async(token,pageSize,budget)=>{
    calls.push(token);assert.equal(pageSize,80);
    const i=token?Number(token.at(-1)):0;
    const raw=JSON.stringify(pages[i]);sizes.push(Buffer.byteLength(raw));
    assert.ok(Buffer.byteLength(raw)<INSTALL_LIMITS.listingBytes);
    const bytes=await boundedResponseBytes(new Response(raw),INSTALL_LIMITS.listingBytes,budget);
    const text=new TextDecoder().decode(bytes);budget.parse(text.length);return JSON.parse(text);
  };
  let budget=createInstallBudget();
  let r=await scanGcsObjects({fetchPage:(t,s)=>page(t,s,budget),budget,now});
  assert.equal(r.complete,false);assert.equal(r.state.nextPageToken,"page-2");assert.equal(r.objects.length,160);
  assert.equal(budget.used.pages,2);assert.ok(budget.used.bytes<=INSTALL_LIMITS.bytes);
  budget=createInstallBudget();
  r=await scanGcsObjects({state:r.state,fetchPage:(t,s)=>page(t,s,budget),budget,now:now+1000});
  assert.equal(r.complete,true);assert.equal(r.objects.length,240);assert.deepEqual(calls,["","page-1","page-2"]);
});

test("oversized listing is reduced and same cursor resumes only after backoff",async()=>{
  let now=100000;
  let budget=createInstallBudget();
  const r=await scanGcsObjects({budget,now,fetchPage:async()=>{throw Error("response exceeds byte cap");}});
  assert.equal(r.complete,false);assert.equal(r.state.pageSize,40);assert.equal(r.state.nextPageToken,"");
  budget=createInstallBudget();
  const blocked=await scanGcsObjects({budget,now:now+1,state:r.state,fetchPage:async()=>{throw Error("must not call");}});
  assert.equal(blocked.complete,false);assert.equal(budget.used.pages,0);
  budget=createInstallBudget();
  const retry=await scanGcsObjects({budget,now:now+900001,state:r.state,fetchPage:async(t,s)=>{assert.equal(t,"");assert.equal(s,40);return {items:[object("202612")]};}});
  assert.equal(retry.complete,true);
});

test("exact shared network, byte, parse, cache limits; streaming cap cancels oversized body",async()=>{
  const budget=createInstallBudget({...INSTALL_LIMITS,requests:3,pages:1,csvs:2,bytes:15,parseChars:10,cacheOps:2,cacheTotalBytes:10});
  budget.take("page");budget.take("csv");budget.take("csv");
  assert.throws(()=>budget.take("csv"),InstallBudgetExceeded);
  const bytes=await boundedResponseBytes(new Response("hello"),10,budget);assert.equal(bytes.byteLength,5);
  await assert.rejects(boundedResponseBytes(new Response("abcdefghijklmnop"),8,budget),/byte cap/);
  assert.ok(budget.used.bytes<=15);
  budget.parse(7);assert.throws(()=>budget.parse(4),InstallBudgetExceeded);
  budget.cacheOp();budget.cacheOp();assert.throws(()=>budget.cacheOp(),InstallBudgetExceeded);
  budget.cacheBytes(6);assert.throws(()=>budget.cacheBytes(5),InstallBudgetExceeded);
});

test("failed old reports do not starve newer months, backoff and generation change",async()=>{
  const objects=[object("202610"),object("202611"),object("202612")];
  const calls=[];let now=100000;
  const fetchReport=async name=>{calls.push(name);if(name.includes("202610"))throw Error("malformed");return csv(row(name.includes("202611")?"2026-11-01":"2026-12-01",0,10,0,0,0,0));};
  let r=await scanInstallHistory({objects,expectedPackage:pkg,now,fetchReport,readBudget:1});
  assert.equal(r.metrics.installCoverage.monthsRead,1);
  r=await scanInstallHistory({objects,expectedPackage:pkg,now:now+1,state:r.state,fetchReport,readBudget:1});
  assert.equal(r.metrics.installCoverage.failedMonths,1);
  r=await scanInstallHistory({objects,expectedPackage:pkg,now:now+2,state:r.state,fetchReport,readBudget:1});
  assert.equal(r.metrics.installCoverage.monthsRead,2);assert.equal(r.metrics.reportedDeviceInstalls,null);
  assert.equal(calls.length,3);
  r=await scanInstallHistory({objects,expectedPackage:pkg,now:now+3,state:r.state,fetchReport,readBudget:1});
  assert.equal(calls.length,3);
  r=await scanInstallHistory({objects,expectedPackage:pkg,now:now+3600002,state:r.state,fetchReport,readBudget:1});
  assert.equal(calls.length,4);
  r=await scanInstallHistory({objects,expectedPackage:pkg,now:now+7200004,state:r.state,fetchReport,readBudget:1});
  assert.equal(calls.length,4);assert.equal(r.metrics.installCoverage.failedMonths,1);
  objects[0]={...objects[0],generation:"2"};
  await scanInstallHistory({objects,expectedPackage:pkg,now:now+7200005,state:r.state,fetchReport,readBudget:1});
  assert.equal(calls.length,5);
});

test("partial listing never exposes aggregate or current snapshot, avoids CSV fetch",async()=>{
  const r=await scanInstallHistory({objects:[object("202612")],expectedPackage:pkg,listingComplete:false,listingReason:"listing_budget",fetchReport:async()=>{throw Error("should not fetch");}});
  assert.equal(r.metrics.reportedDeviceInstalls,null);assert.equal(r.metrics.activeInstalls,null);
  assert.equal(r.metrics.installCoverage.listingComplete,false);
  assert.equal(r.metrics.installCoverage.reason,"listing_budget");
});

test("country report uses exact device metric, marks unknown whole ranking on bad rows",()=>{
  const header="Date,Package Name,Country,Daily Device Installs,Daily User Installs,Installs on active devices";
  const report=(...lines)=>[header,...lines].join("\n");
  const x=(date,c,dl,users,active)=>[date,pkg,c,dl,users,active].join(",");
  const good=parseCountrySummary(report(x("2026-12-01","DE",2,99,4),x("2026-12-02","DE",3,99,5),x("2026-12-02","CH",1,99,1)),pkg,"202612");
  assert.equal(good.coverage.complete,true);assert.equal(good.coverage.scope,"latest_available_month");
  assert.equal(good.rows[0].downloads,5);assert.equal(good.rows[0].activeInstalls,5);
  const bad=parseCountrySummary(report(x("2026-12-01","DE",2,99,4),x("2026-12-02","CH","",99,5)),pkg,"202612");
  assert.equal(bad.coverage.complete,false);assert.deepEqual(bad.rows,[]);
  const gap=parseCountrySummary(report(x("2026-12-01","DE",2,99,4),x("2026-12-03","CH",1,99,5)),pkg,"202612");
  assert.equal(gap.coverage.complete,false);assert.deepEqual(gap.rows,[]);
});

test("worker route architecture uses bounded shared budget, bucket namespace, auth and no requester pays",()=>{
  const src=readFileSync(new URL("../workers/play-metrics/src/index.ts",import.meta.url),"utf8");
  assert.match(src,/\?bucket=/);
  assert.match(src,/listingComplete: listing\.complete/);
  assert.match(src,/topCountries: country\.rows,\s*countryCoverage: country\.coverage/);
  assert.match(src,/const limit = Math\.min\(2,/);
  assert.match(src,/fetchInstallStatsFromGcs\(token, env\.PLAY_GCS_BUCKET, pkg, budget, listing, 1\)/);
  assert.doesNotMatch(src,/userProject|x-goog-user-project/i);
  for(const path of ["/summary","/apps","/metrics"]){
    const part=src.slice(src.indexOf('if (pathname === "'+path+'")'));
    assert.ok(part.indexOf("isAuthorizedRequest(request, env)")<part.indexOf("getGoogleAccessToken(sa)"));
  }
});
