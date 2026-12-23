import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const docs=readFileSync(new URL("../docs/app-metrics/index.html",import.meta.url),"utf8");
const pub=readFileSync(new URL("../public/app-metrics/index.html",import.meta.url),"utf8");
test("dashboard mirrors and narrowly scoped OAuth",()=>{
  assert.equal(docs,pub);
  assert.match(docs,/const ADMOB_REPORT_SCOPE="https:\/\/www\.googleapis\.com\/auth\/admob\.report"/);
  assert.match(docs,/include_granted_scopes:false/);
  assert.match(docs,/admobLiveGrant=null/);
  assert.match(docs,/admob\.googleapis\.com\/v1\/accounts\/pub-3267645357699448\/networkReport:generate/);
});
const section=docs.slice(docs.indexOf("function admobMonthRange"),docs.indexOf("async function fetchAdmobLive"));
const {admobMonthRange,parseAdmobLiveReport}=new Function(section+";return {admobMonthRange,parseAdmobLiveReport};")();
const date=new Date("2026-12-23T21:40:00Z");
const range=admobMonthRange(date);
const h={header:{dateRange:range,localizationSettings:{currencyCode:"EUR"},reportingTimeZone:"America/Los_Angeles"}};
const r=(id,e)=>({row:{dimensionValues:{APP:{value:id,displayLabel:id}},metricValues:{ESTIMATED_EARNINGS:{microsValue:String(e)},IMPRESSIONS:{integerValue:"4"},AD_REQUESTS:{integerValue:"5"},MATCHED_REQUESTS:{integerValue:"4"},CLICKS:{integerValue:"0"}}}});
const f={footer:{matchingRowCount:"2"}};
test("maintains unrounded micros and report-date metadata",()=>{
  const result=parseAdmobLiveReport([h,r("A",13300),r("B",23700),f],range,date);
  assert.equal(result.totals.EUR,37000);
  assert.equal(result.rows.length,2);
  assert.equal(result.endDate,"2026-12-23");
  assert.equal(result.status,"ok");
});
test("fails closed on duplicate rows, invalid currency, missing footer",()=>{
  assert.throws(()=>parseAdmobLiveReport([h,r("A",1),r("A",1),f],range,date));
  assert.throws(()=>parseAdmobLiveReport([h,r("A",1)],range,date));
  assert.throws(()=>parseAdmobLiveReport([{header:{...h.header,localizationSettings:{currencyCode:"USD"}}},r("A",1),f],range,date));
});
test("warning is partial; only confirmed empty report is zero",()=>{
  assert.equal(parseAdmobLiveReport([h,r("A",1),{footer:{matchingRowCount:"1",warnings:[{type:"DATA_DELAYED"}]}}],range,date).status,"partial");
  assert.equal(parseAdmobLiveReport([h,{footer:{matchingRowCount:"0"}}],range,date).totals.EUR,0);
  assert.throws(()=>parseAdmobLiveReport([h,{footer:{}}],range,date));
});
