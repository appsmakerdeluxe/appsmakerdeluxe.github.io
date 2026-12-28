import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseCsv, parseOverview, decodeCsv, listAllGcsObjects, scanInstallHistory, numberOrNull } from "../workers/play-metrics/src/install-metrics.mjs";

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

test("dashboard v2 mirrors, never aggregates partial metrics or legacy snapshot values", ()=>{
  const pub=readFileSync(new URL("../public/app-metrics/index.html",import.meta.url),"utf8");
  const docs=readFileSync(new URL("../docs/app-metrics/index.html",import.meta.url),"utf8");
  assert.equal(pub,docs);
  const src=pub.slice(pub.indexOf("const installNumber"),pub.indexOf("function updateKpis()"));
  const helpers=new Function("const fmt=String;"+src+";return {completeMetricSum,fmtInstall,coverageLabel};")();
  assert.equal(helpers.completeMetricSum([{installMetricVersion:2,n:0},{installMetricVersion:2,n:4}],"n"),4);
  assert.equal(helpers.completeMetricSum([{installMetricVersion:2,n:0},{installMetricVersion:2,n:null}],"n"),null);
  assert.equal(helpers.completeMetricSum([{installMetricVersion:1,n:7}],"n"),null);
  assert.equal(helpers.fmtInstall(null),"Unbekannt");
  assert.equal(helpers.fmtInstall(0),"0");
  assert.match(helpers.coverageLabel({monthsRead:2,monthsListed:4,from:"2026-01-01",to:"2026-02-01",complete:false}),/unvollständig/);
  assert.match(pub,/data\.installMetricVersion === 2 \? data\.reportedDeviceInstalls/);
});
