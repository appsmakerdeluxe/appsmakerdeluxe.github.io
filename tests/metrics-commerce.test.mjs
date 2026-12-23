import test from "node:test";
import assert from "node:assert/strict";
import {aggregatePlay,aggregateAds,parseSocialSnapshot,totalsByCurrency,readReportZip} from "../workers/play-metrics/src/commerce.mjs";
test("gross refunds and currencies remain distinct; no personal data in result",()=>{
  const csv="Package ID,Product Type,Currency of Sale,Charged Amount,Financial Status,Order Number\ncom.test.app,One-time product,EUR,2.99,charged,PRIVATE\ncom.test.app,One-time product,EUR,1.00,partial refund,PRIVATE\ncom.test.app,One-time product,CHF,2.30,charged,PRIVATE\ncom.test.app,Paid app,EUR,10,charged,PRIVATE";
  const x=aggregatePlay([csv],"gross");
  assert.deepEqual(totalsByCurrency(x.rows),{EUR:1990000,CHF:2300000});
  assert.equal(x.excluded,1);assert.ok(!JSON.stringify(x).includes("PRIVATE"));
});
test("net report uses merchant currency, signed fee and tax",()=>{
  const csv="Package ID,Product Type,Merchant Currency,Amount (Merchant Currency),Transaction Type\ncom.test.app,One-time product,EUR,3,Charge\ncom.test.app,One-time product,EUR,-0.45,Google fee\ncom.test.app,One-time product,EUR,-0.3,Tax";
  assert.deepEqual(totalsByCurrency(aggregatePlay([csv],"net").rows),{EUR:2250000});
});
test("AdMob join uses ID, not label",()=>{
  const rows=[{header:{localizationSettings:{currencyCode:"EUR"},reportingTimeZone:"America/Los_Angeles"}},{row:{dimensionValues:{APP:{value:"A",displayLabel:"wrong.label"}},metricValues:{ESTIMATED_EARNINGS:{microsValue:"10000"},IMPRESSIONS:{integerValue:"4"},CLICKS:{integerValue:"0"},AD_REQUESTS:{integerValue:"10"},MATCHED_REQUESTS:{integerValue:"5"}}}},{footer:{matchingRowCount:"1"}}];
  const d=aggregateAds(rows,[{platform:"ANDROID",appId:"A",linkedAppInfo:{appStoreId:"com.test.app"}}]);
  assert.equal(d.rows[0].packageName,"com.test.app");assert.equal(d.rows[0].amountMicros,10000);
  assert.throws(()=>aggregateAds(rows.slice(0,2),[]));
});
test("unknown status and invalid money fail closed",()=>{
  assert.throws(()=>aggregatePlay(["Package ID,Product Type,Currency of Sale,Charged Amount,Financial Status\ncom.test.app,One-time product,EUR,garbage,charged"],"gross"));
});
test("social snapshot rejects made-up platforms, negative counts and preserves unavailable",()=>{
  const p={platform:"youtube",account:"@test",source:"YouTube Studio",status:"ok",startDate:"2026-12-01",endDate:"2026-12-22",observedAt:"2026-12-22T13:00:00Z",views:12};
  assert.equal(parseSocialSnapshot({platforms:[p]})[0].views,12);
  assert.throws(()=>parseSocialSnapshot({platforms:[{...p,views:-1}]}));
  assert.equal(parseSocialSnapshot({platforms:[{...p,status:"unavailable"}]})[0].views,null);
});
test("invalid ZIP fails before reading payload",async()=>assert.rejects(readReportZip(new ArrayBuffer(22))));

import {parseAdMobSnapshot,parseAdMobTsv} from "../workers/play-metrics/src/commerce.mjs";
test("AdMob rounded TSV snapshot preserves independent total and rejects invalid duplicate rows",()=>{
const meta={source:"AdMob Network Report export",currency:"EUR",startDate:"2020-01-01",endDate:"2020-01-31",observedAt:"2020-01-31T12:00:00Z",totalMicros:10000};
const tsv="App\tGeschätzte Einnahmen (EUR)\tAnfragen\tAnfragen mit Übereinstimmung\tImpressionen\tKlicks\nFixture A\t0,01\t3\t2\t1\t0\nFixture B\t0,01\t1\t1\t1\t0";
const d=parseAdMobTsv(tsv,meta);assert.equal(d.totals.EUR,10000);assert.equal(d.rows.length,2);assert.equal(d.rows[0].packageName,null);assert.throws(()=>parseAdMobSnapshot({...meta,rows:[d.rows[0],d.rows[0]]}));assert.throws(()=>parseAdMobSnapshot({...meta,rows:[{...d.rows[0],matchedRequests:4}]}));assert.throws(()=>parseAdMobSnapshot({...meta,startDate:"2020-01-32",rows:d.rows}));assert.throws(()=>parseAdMobSnapshot({...meta,totalMicros:10000000,rows:d.rows}));
});
