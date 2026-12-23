// Aggregate-only report helpers. No transaction IDs, buyer details or credentials returned.
export function parseCsv(text) {
  const rows=[]; let row=[], val="", quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){if(c==='"'&&text[i+1]==='"'){val+='"';i++;}else if(c==='"')quoted=false;else val+=c;}
    else if(c==='"'&&!val)quoted=true;
    else if(c===','){row.push(val);val="";}
    else if(c==='\n'){row.push(val.replace(/\r$/,""));if(row.some(Boolean))rows.push(row);row=[];val="";}
    else val+=c;
  }
  if(quoted)throw Error("CSV_INVALID");
  if(row.length||val){row.push(val.replace(/\r$/,""));if(row.some(Boolean))rows.push(row);}
  return rows;
}
function moneyMicros(value){
  const n=String(value??"").trim().replace(/,/g,"");
  if(!/^-?\d+(?:\.\d{1,6})?$/.test(n))throw Error("AMOUNT_INVALID");
  const x=Math.round(Number(n)*1e6);if(!Number.isSafeInteger(x))throw Error("AMOUNT_INVALID");return x;
}
export function aggregatePlay(csvs, kind){
  const output=new Map();let excluded=0,unclassified=0;
  for(const csv of csvs){
    const rows=parseCsv(csv);const cols=rows.shift()?.map(x=>x.replace(/^\uFEFF/,"").trim().toLowerCase())??[];
    const required=kind==="gross"?["package id","product type","currency of sale","charged amount","financial status"]:["package id","product type","merchant currency","amount (merchant currency)","transaction type"];
    const ix=required.map(x=>cols.indexOf(x));if(ix.some(x=>x<0))throw Error("REPORT_SCHEMA");
    for(const row of rows){
      const [pkg,type,cur,amount,state]=ix.map(x=>row[x]); 
      if(!["one-time product","in-app product","subscription"].includes(String(type).toLowerCase())){excluded++;if(String(type).toLowerCase()!=="paid app")unclassified++;continue;}
      if(!/^[a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+$/.test(pkg)||!/^[A-Z]{3}$/.test(cur))throw Error("REPORT_SCHEMA");
      const status=String(state).toLowerCase().trim();
      let micros=moneyMicros(amount);
      if(kind==="gross"){
        if(status==="charged")micros=Math.abs(micros);
        else if(["refund","refunded","partial refund"].includes(status))micros=-Math.abs(micros);
        else throw Error("UNKNOWN_SALES_STATUS");
      }
      const key=pkg+"|"+cur;
      const prev=output.get(key)||0; if(!Number.isSafeInteger(prev+micros))throw Error("AMOUNT_INVALID");output.set(key,prev+micros);
    }
  }
  return {rows:[...output].map(([key,micros])=>{const [packageName,currency]=key.split("|");return {packageName,currency,amountMicros:micros};}),excluded,unclassified};
}
export function aggregateAds(messages,apps){
  if(!Array.isArray(messages))throw Error("REPORT_SCHEMA");
  const header=messages[0]?.header,footer=messages.at(-1)?.footer;
  const currency=header?.localizationSettings?.currencyCode;
  if(!footer||!currency||!header?.reportingTimeZone)throw Error("REPORT_SCHEMA");
  const map=new Map(apps.filter(a=>a.platform==="ANDROID"&&a.linkedAppInfo?.appStoreId).map(a=>[a.appId,a.linkedAppInfo.appStoreId]));
  const rows=[]; const seen=new Set();
  for(const msg of messages){
    if(!msg.row)continue;
    const a=msg.row.dimensionValues?.APP;const mv=msg.row.metricValues;
    if(!a?.value||seen.has(a.value))throw Error("REPORT_SCHEMA");
    seen.add(a.value);
    const val=(name,key)=>{const s=mv?.[name]?.[key];if(s==null||!/^\d+$/.test(String(s))||!Number.isSafeInteger(Number(s)))throw Error("REPORT_SCHEMA");return Number(s)};
    rows.push({admobAppId:a.value,packageName:map.get(a.value)||null,name:a.displayLabel||a.value,currency,
      amountMicros:val("ESTIMATED_EARNINGS","microsValue"),impressions:val("IMPRESSIONS","integerValue"),
      clicks:val("CLICKS","integerValue"),requests:val("AD_REQUESTS","integerValue"),matchedRequests:val("MATCHED_REQUESTS","integerValue")});
  }
  return {status:footer.warnings?.length||Number(footer.matchingRowCount)>rows.length?"partial":"ok",currency,timezone:header.reportingTimeZone,rows};
}
export function totalsByCurrency(rows){
  const totals=new Map();for(const {currency,amountMicros} of rows){let n=(totals.get(currency)||0)+amountMicros;if(!Number.isSafeInteger(n))throw Error("AMOUNT_INVALID");totals.set(currency,n);}return Object.fromEntries(totals);
}
export function parseSocialSnapshot(payload){
  if(!payload||!Array.isArray(payload.platforms)||payload.platforms.length>3)throw Error("BAD_SNAPSHOT");
  const seen=new Set();return payload.platforms.map(p=>{
    if(!["youtube","instagram","tiktok"].includes(p.platform)||seen.has(p.platform))throw Error("BAD_SNAPSHOT");seen.add(p.platform);
    if(!["ok","partial","unavailable"].includes(p.status))throw Error("BAD_SNAPSHOT");
    if(!/^[a-zA-Z0-9_.@-]{1,100}$/.test(p.account)||!["YouTube Studio","Instagram Insights","TikTok Studio","YouTube Analytics API","Instagram Graph API","TikTok Display API"].includes(p.source))throw Error("BAD_SNAPSHOT");
    if(!/^\d{4}-\d{2}-\d{2}$/.test(p.startDate)||!/^\d{4}-\d{2}-\d{2}$/.test(p.endDate)||p.startDate>p.endDate||!Number.isFinite(Date.parse(p.observedAt))||Date.parse(p.observedAt)>Date.now()+60000)throw Error("BAD_SNAPSHOT");
    const count=x=>{if(x==null)return null;if(!Number.isSafeInteger(x)||x<0)throw Error("BAD_SNAPSHOT");return x};
    return {platform:p.platform,status:p.status,account:p.account,source:p.source,startDate:p.startDate,endDate:p.endDate,observedAt:p.observedAt,views:p.status==="unavailable"?null:count(p.views),reach:p.status==="unavailable"?null:count(p.reach),followers:p.status==="unavailable"?null:count(p.followers)};
  });
}

const MAX_ZIP=8*1024*1024,MAX_CSV=24*1024*1024;
export async function readReportZip(buf){
  if(buf.byteLength>MAX_ZIP||buf.byteLength<22)throw Error("ZIP_LIMIT");
  const d=new DataView(buf),b=new Uint8Array(buf);let e=-1;
  for(let i=buf.byteLength-22;i>=Math.max(0,buf.byteLength-65557);i--)if(d.getUint32(i,true)===0x06054b50&&i+22+d.getUint16(i+20,true)===buf.byteLength){e=i;break;}
  if(e<0||d.getUint16(e+4,true)||d.getUint16(e+6,true))throw Error("ZIP_FORMAT");
  const count=d.getUint16(e+10,true);let offset=d.getUint32(e+16,true);if(count>32||offset>=e)throw Error("ZIP_FORMAT");
  const csvs=[];let total=0;
  for(let i=0;i<count;i++){
    if(offset+46>e||d.getUint32(offset,true)!==0x02014b50)throw Error("ZIP_FORMAT");
    const flags=d.getUint16(offset+8,true),method=d.getUint16(offset+10,true),comp=d.getUint32(offset+20,true),size=d.getUint32(offset+24,true);
    const nameLen=d.getUint16(offset+28,true),extra=d.getUint16(offset+30,true),comment=d.getUint16(offset+32,true),local=d.getUint32(offset+42,true);
    const name=new TextDecoder().decode(b.subarray(offset+46,offset+46+nameLen));
    offset+=46+nameLen+extra+comment;
    if(!name.toLowerCase().endsWith(".csv"))continue;
    total+=size;
    if(total>MAX_CSV||flags&1||![0,8].includes(method)||local+30>e||d.getUint32(local,true)!==0x04034b50)throw Error("ZIP_FORMAT");
    const start=local+30+d.getUint16(local+26,true)+d.getUint16(local+28,true);
    if(start+comp>e)throw Error("ZIP_FORMAT");
    let bytes=b.subarray(start,start+comp);
    if(method===8){
      const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
      const chunks=[];let length=0;
      try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>size||length>MAX_CSV)throw Error("ZIP_LIMIT");chunks.push(value);}}
      finally{await reader.cancel().catch(()=>{});}
      bytes=new Uint8Array(length);let p=0;for(const c of chunks){bytes.set(c,p);p+=c.length;}
    }
    if(bytes.length!==size)throw Error("ZIP_FORMAT");
    const enc=bytes[0]===255&&bytes[1]===254?"utf-16le":bytes[0]===254&&bytes[1]===255?"utf-16be":"utf-8";
    csvs.push(new TextDecoder(enc,{fatal:true}).decode(bytes));
  }
  if(!csvs.length)throw Error("ZIP_NO_CSV");return csvs;
}
export async function boundedRead(response,max=MAX_ZIP){
  if(Number(response.headers.get("Content-Length"))>max||!response.body)throw Error("REPORT_LIMIT");
  const reader=response.body.getReader(), chunks=[];let length=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>max)throw Error("REPORT_LIMIT");chunks.push(value);}}
  finally{await reader.cancel().catch(()=>{});}
  const data=new Uint8Array(length);let p=0;for(const c of chunks){data.set(c,p);p+=c.length;}return data.buffer;
}

/** Parse an official AdMob German TSV export, with metadata verified in the same report UI.
 * CSV is rounded to cents; the separately observed report total is authoritative, never row sum. */
export function parseAdMobSnapshot(input){
  if(!input || input.source!=="AdMob Network Report export" || input.currency!=="EUR" ||
     !/^\d{4}-\d{2}-\d{2}$/.test(input.startDate)||!/^\d{4}-\d{2}-\d{2}$/.test(input.endDate)||
     input.startDate>input.endDate||input.startDate.slice(0,7)!==input.endDate.slice(0,7)||
     !Number.isFinite(Date.parse(input.observedAt))||Date.parse(input.observedAt)>Date.now()+60000||
     !Array.isArray(input.rows)||input.rows.length>500)throw Error("BAD_ADMOB_SNAPSHOT");
  const count=x=>{if(!Number.isSafeInteger(x)||x<0)throw Error("BAD_ADMOB_SNAPSHOT");return x;};
  const micros=x=>{if(!Number.isSafeInteger(x)||x<0||x%10000!==0)throw Error("BAD_ADMOB_SNAPSHOT");return x;};
  for(const d of [input.startDate,input.endDate])if(!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d||d>input.observedAt.slice(0,10))throw Error("BAD_ADMOB_SNAPSHOT");
  const seen=new Set(),rows=input.rows.map(r=>{
    if(typeof r.name!=="string"||!r.name.trim()||r.name.length>200||seen.has(r.name))throw Error("BAD_ADMOB_SNAPSHOT");seen.add(r.name);
    const requests=count(r.requests),matchedRequests=count(r.matchedRequests),impressions=count(r.impressions),clicks=count(r.clicks);
    if(matchedRequests>requests)throw Error("BAD_ADMOB_SNAPSHOT");
    return {name:r.name,packageName:null,currency:"EUR",amountMicros:micros(r.amountMicros),requests,matchedRequests,impressions,clicks};
  });
  const total=micros(input.totalMicros);
  // Rounding of individual rows can differ from report total by half a cent per row.
  if(Math.abs(rows.reduce((n,r)=>n+r.amountMicros,0)-total)>10000*Math.max(1,rows.length))throw Error("BAD_ADMOB_SNAPSHOT");
  return {status:"ok",source:input.source,kind:"estimated",precision:"rounded-cents",currency:"EUR",period:input.endDate.slice(0,7),startDate:input.startDate,endDate:input.endDate,asOf:input.observedAt,rows,totals:{EUR:total},inventory:[]};
}
export function parseAdMobTsv(tsv,meta){
  if(typeof tsv!=="string"||tsv.length>1000000)throw Error("REPORT_LIMIT");
  const lines=tsv.replace(/^\uFEFF/,"").split(/\r?\n/).filter(Boolean);
  const headers=(lines.shift()||"").split("\t");
  const names=["App","Geschätzte Einnahmen (EUR)","Anfragen","Anfragen mit Übereinstimmung","Impressionen","Klicks"];
  const cols=names.map(n=>headers.indexOf(n));if(cols.some(i=>i<0))throw Error("REPORT_SCHEMA");
  const number=v=>{if(!/^\d+$/.test(v))throw Error("REPORT_SCHEMA");return Number(v)};
  const money=v=>{if(!/^\d+,\d{2}$/.test(v))throw Error("REPORT_SCHEMA");return Number(v.replace(",",""))*10000};
  const rows=lines.map(line=>{const cells=line.split("\t");if(cells.length!==headers.length)throw Error("REPORT_SCHEMA");
    const [name,amount,requests,matchedRequests,impressions,clicks]=cols.map(i=>cells[i]);return {name,amountMicros:money(amount),requests:number(requests),matchedRequests:number(matchedRequests),impressions:number(impressions),clicks:number(clicks)};
  });
  return parseAdMobSnapshot({...meta,rows});
}
