// Read-only Google Play install CSV semantics. No app-account or network credentials.
export const INSTALL_METRIC_VERSION = 2;

export function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === '"') {
      if (quoted && source[i + 1] === '"') { cell += '"'; i++; }
      else if (quoted) quoted = false;
      else if (cell === "") quoted = true;
      else throw new Error("Malformed CSV quote");
    } else if (!quoted && ch === ",") { row.push(cell); cell = ""; }
    else if (!quoted && (ch === "\r" || ch === "\n")) {
      if (ch === "\r" && source[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some(v => v.trim() !== "")) rows.push(row);
      row = []; cell = "";
    } else cell += ch;
  }
  if (quoted) throw new Error("Unterminated CSV quote");
  row.push(cell);
  if (row.some(v => v.trim() !== "")) rows.push(row);
  return rows;
}

export function decodeCsv(buffer) {
  const bytes = new Uint8Array(buffer);
  return new TextDecoder(bytes[0] === 255 && bytes[1] === 254 ? "utf-16le" :
    bytes[0] === 254 && bytes[1] === 255 ? "utf-16be" : "utf-8").decode(buffer);
}

function normalizedHeader(s) { return s.trim().toLowerCase().replace(/\s+/g, " "); }
export function numberOrNull(raw) {
  if (typeof raw !== "string" || !/^\d+$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return Number.isSafeInteger(n) ? n : null;
}

const HEADERS = {
  userTotal: ["total user installs"],
  deviceTotal: ["total device installs"],
  active: ["installs on active devices", "active device installs", "active installs"],
  dailyDevices: ["daily device installs"],
  dailyUsers: ["daily user installs"],
  dailyUninstalls: ["daily device uninstalls"],
  dailyUpgrades: ["daily device upgrades"],
  installEvents: ["install events"],
  uninstallEvents: ["uninstall events"],
  updateEvents: ["update events"],
};

export function parseOverview(text, expectedPackage, expectedMonth) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("No report rows");
  const headers = rows[0].map(normalizedHeader);
  const dateIndex = headers.indexOf("date");
  const packageIndex = headers.indexOf("package name");
  if (dateIndex < 0 || packageIndex < 0 || new Set(headers).size !== headers.length)
    throw new Error("Invalid report headers");
  const idx = Object.fromEntries(Object.entries(HEADERS).map(([field, names]) =>
    [field, names.map(n => headers.indexOf(n)).find(n => n >= 0) ?? -1]));
  const dates = new Set();
  return rows.slice(1).map(row => {
    const date = row[dateIndex]?.trim();
    if (row.length !== headers.length || row[packageIndex]?.trim() !== expectedPackage ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date || "") || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date ||
      date.slice(0, 7).replace("-", "") !== expectedMonth || dates.has(date))
      throw new Error("Invalid or duplicate report row");
    dates.add(date);
    return { date, ...Object.fromEntries(Object.entries(idx).map(([field, col]) =>
      [field, col < 0 ? null : numberOrNull(row[col])])) };
  }).sort((a, b) => a.date.localeCompare(b.date));
}

export async function listAllGcsObjects(fetchPage) {
  const objects = new Map(), seen = new Set();
  let pageToken = "";
  do {
    if (seen.has(pageToken)) throw new Error("Repeated GCS page token");
    seen.add(pageToken);
    const page = await fetchPage(pageToken);
    if (!page || typeof page !== "object" || (page.items !== undefined && !Array.isArray(page.items)))
      throw new Error("Invalid GCS page");
    for (const item of page.items || []) {
      if (typeof item.name !== "string") throw new Error("Invalid GCS object");
      objects.set(item.name, { name: item.name, generation: typeof item.generation === "string" ? item.generation : null });
    }
    pageToken = page.nextPageToken || "";
    if (typeof pageToken !== "string") throw new Error("Invalid GCS page token");
  } while (pageToken);
  return [...objects.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function consecutiveMonths(months) {
  return months.every((m,i) => {
    if (!i) return true;
    const prev = months[i-1];
    const y = Number(prev.slice(0,4)), mo = Number(prev.slice(4));
    return Number(m) === (mo === 12 ? (y+1)*100+1 : y*100+mo+1);
  });
}

function sumField(rows, field, complete) {
  if (!complete || !rows.length || rows.some(r => !Number.isSafeInteger(r[field]))) return null;
  const total = rows.reduce((s,r)=>s+r[field],0);
  return Number.isSafeInteger(total) ? total : null;
}

export function unknownInstallStats() {
  return {
    installMetricVersion: INSTALL_METRIC_VERSION,
    totalDownloads: null, // compatibility alias; never mixed with users or events
    reportedDeviceInstalls: null, reportedUserInstalls: null,
    reportedInstallEvents: null, cumulativeUserInstalls: null, cumulativeDeviceInstalls: null,
    activeInstalls: null, dailyInstalls: null, dailyUninstalls: null, dailyUpgrades: null,
    installEvents: null, uninstallEvents: null, updateEvents: null, trend14d: [],
    installCoverage: { complete: false, monthsListed: 0, monthsRead: 0, from: null, to: null, missingMonths: false },
  };
}

/**
 * Work through the entire paginated archive progressively within a small explicit
 * request budget. Cached monthly generations prevent repeat downloads. Lack of
 * data, a failed/partial scan or holes in available months return null, never 0.
 * A reported zero remains zero. Cumulative user/device snapshots, daily
 * user/device installs and install events are kept strictly separate.
 */
export async function scanInstallHistory({ objects, expectedPackage, state = {}, fetchReport, readBudget = 4 }) {
  const prefix = "stats/installs/installs_" + expectedPackage + "_";
  const files = objects.filter(o => o.name.startsWith(prefix) && /^\d{6}_overview\.csv$/.test(o.name.slice(prefix.length)))
    .map(o => ({...o, month:o.name.slice(prefix.length,prefix.length+6)})).sort((a,b)=>a.month.localeCompare(b.month));
  const next = Object.create(null);
  for (const f of files) {
    const cached = state[f.name];
    if (f.generation && cached?.generation === f.generation && Array.isArray(cached.rows) && cached.rows.length)
      next[f.name] = cached;
  }
  // Latest first for current metrics; then oldest unfinished month. A bounded
  // request is not a date cutoff: the next visit resumes missing generations.
  const pending = files.filter(f => !next[f.name]);
  if (pending.length && pending.at(-1).name === files.at(-1)?.name) pending.unshift(pending.pop());
  const failures = [];
  for (const f of pending.slice(0,readBudget)) {
    try {
      const rows = parseOverview(await fetchReport(f.name), expectedPackage, f.month);
      next[f.name] = { generation:f.generation, rows };
    } catch { failures.push(f.name); }
  }
  const metrics = unknownInstallStats();
  const read = files.filter(f=>next[f.name]);
  const allRows = read.flatMap(f=>next[f.name].rows).sort((a,b)=>a.date.localeCompare(b.date));
  const completeMonths = files.length > 0 && consecutiveMonths(files.map(f=>f.month));
  const datesUnique = new Set(allRows.map(r=>r.date)).size === allRows.length;
  const consecutiveDays = allRows.every((r,i) => i===0 || Date.parse(r.date)-Date.parse(allRows[i-1].date) === 86400000);
  const complete = files.length > 0 && read.length === files.length && completeMonths && datesUnique && consecutiveDays;
  const latest = files.length ? next[files.at(-1).name]?.rows.at(-1) : null;
  metrics.installCoverage = { complete, monthsListed:files.length, monthsRead:read.length,
    from:allRows[0]?.date ?? null, to:allRows.at(-1)?.date ?? null,
    missingMonths:files.length > 0 && !completeMonths };
  metrics.reportedDeviceInstalls = sumField(allRows,"dailyDevices",complete);
  metrics.reportedUserInstalls = sumField(allRows,"dailyUsers",complete);
  metrics.reportedInstallEvents = sumField(allRows,"installEvents",complete);
  metrics.totalDownloads = metrics.reportedDeviceInstalls;
  if (latest) {
    metrics.cumulativeUserInstalls = latest.userTotal;
    metrics.cumulativeDeviceInstalls = latest.deviceTotal;
    metrics.activeInstalls = latest.active;
    metrics.dailyInstalls = latest.dailyDevices;
    metrics.dailyUninstalls = latest.dailyUninstalls;
    metrics.dailyUpgrades = latest.dailyUpgrades;
    metrics.installEvents = latest.installEvents;
    metrics.uninstallEvents = latest.uninstallEvents;
    metrics.updateEvents = latest.updateEvents;
    // Do not turn missing data into a zero trend.
    const period = allRows.slice(-14);
    if (period.length && period.at(-1).date === latest.date && period.every(r => r.dailyDevices !== null) &&
        period.every((r,i) => i===0 || Date.parse(r.date)-Date.parse(period[i-1].date) === 86400000))
      metrics.trend14d = period.map(r=>r.dailyDevices);
  }
  return { metrics, state:next, failures };
}
