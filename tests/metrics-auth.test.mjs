import assert from "node:assert/strict";
import test from "node:test";
import worker from "../workers/play-metrics/src/index.ts";

const base = "https://metrics.test";
const expected = {
  aud: "696196275424-2ic2k0gj73fihss647si3n344lp1eun6.apps.googleusercontent.com",
  email: "appsmakerdeluxe@gmail.com",
  email_verified: "true",
  iss: "https://accounts.google.com",
};
const direct = (path, headers = {}, env = {}) =>
  worker.fetch(new Request(base + path, {headers}),env);
test("direct header routes, anonymous denial and legacy credential URL retirement", async () => {
  for (const route of ["/snapshot","/play-check","/summary","/apps","/metrics","/revenue-summary","/social-summary","/admob-snapshot","/reviews-summary"]) {
    assert.equal((await direct(route)).status,403,route);
  }
  const env = {AI_API_KEY:"synthetic-test-value"};
  assert.equal((await direct("/snapshot",{"X-Api-Key":env.AI_API_KEY},env)).status,200);
  assert.equal((await direct("/snapshot",{"X-Api-Key":"wrong"},env)).status,403);
  assert.equal((await direct("/ai/synthetic-test-value/snapshot",{},env)).status,404);
  assert.equal((await direct("/ai/synthetic-test-value/apps",{"X-Api-Key":env.AI_API_KEY},env)).status,404);
  assert.equal((await direct("/health")).status,200);
});

test("Google identity gate and cache obey signed expiration and 60s cap", async () => {
  const realDate = Date.now, realFetch = globalThis.fetch;
  let now = 1800000000000, calls=0;
  let payload = {...expected,exp:String(now/1000+5)};
  Date.now = () => now;
  globalThis.fetch = async (url, opts) => {
    calls++;
    assert.equal(url,"https://oauth2.googleapis.com/tokeninfo");
    assert.equal(opts.method,"POST");
    assert.ok(opts.body instanceof URLSearchParams);
    assert.ok(opts.body.get("id_token"));
    return Response.json(payload);
  };
  const id = (v) => ({"Authorization":"Bearer "+v});
  try {
    assert.equal((await direct("/snapshot",id("expiry"))).status,200);
    now+=4000;
    assert.equal((await direct("/snapshot",id("expiry"))).status,200);
    assert.equal(calls,1);
    now+=1000;
    assert.equal((await direct("/snapshot",id("expiry"))).status,403);
    assert.equal(calls,2);
    payload={...expected,exp:now/1000+3600};
    assert.equal((await direct("/snapshot",id("long"))).status,200);
    now+=59999;
    assert.equal((await direct("/snapshot",id("long"))).status,200);
    assert.equal(calls,3);
    now+=1;
    assert.equal((await direct("/snapshot",id("long"))).status,200);
    assert.equal(calls,4);
    for(const [suffix,patch] of [
      ["email",{email:"other@example.invalid"}],
      ["aud",{aud:"wrong-client"}],
      ["verified",{email_verified:false}],
      ["issuer",{iss:"https://other.invalid"}],
      ["exp",{exp:"invalid"}],
      ["missing",{exp:undefined}],
    ]){
      payload={...expected,exp:now/1000+100,...patch};
      assert.equal((await direct("/snapshot",id(suffix))).status,403,suffix);
    }
    globalThis.fetch=async()=>{throw new Error("offline")};
    assert.equal((await direct("/snapshot",id("network-fail"))).status,403);
  } finally { Date.now=realDate; globalThis.fetch=realFetch; }
});
