import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("renders the finished German portfolio with real app links", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  const html = await response.text();
  assert.match(html, /<html lang="de">/i);
  assert.match(html, /<title>AppsMakerDeluxe Studios \| Android-Produkte<\/title>/i);
  assert.match(html, /<link rel="canonical" href="https:\/\/appsmakerdeluxe\.com\/"\s*\/>/i);
  assert.match(html, /<link rel="icon" href="https:\/\/appsmakerdeluxe\.com\/favicon\.png"\s*\/>/i);
  assert.doesNotMatch(html, /<meta[^>]+name="robots"[^>]+noindex/i);
  assert.match(html, /application\/ld\+json/);
  const schemas = [...html.matchAll(/<script\b(?=[^>]*type="application\/ld\+json")[^>]*>([\s\S]*?)<\/script>/gi)]
    .map(([, json]) => JSON.parse(json));
  assert.ok(schemas.some((schema) => schema["@type"] === "Organization"));
  const appList = schemas.find((schema) => schema["@type"] === "ItemList");
  assert.ok(appList);
  assert.ok(appList.itemListElement.length >= 30);
  assert.ok(appList.itemListElement.some((item) => item.name === "BrewVori"));
  assert.match(html, /Apps, die sich/);
  for (const appId of [
    "com.appsmakerdeluxe.colorwupp",
    "de.appsmakerdeluxe.daymigo",
    "de.appsmakerdeluxe.lemivo",
    "de.appsmakerdeluxe.riftivo",
    "de.appsmakerdeluxe.riftivo3d",
    "com.appsmakerdeluxe.mylovecalculator",
    "de.appsmakerdeluxe.buymorrow",
    "de.appsmakerdeluxe.everago",
    "com.appsmakerdeluxe.callblockerplus",
    "com.draven.indexgenie",
    "de.appsmakerdeluxe.luxcue",
    "de.appsmakerdeluxe.storivio",
    "de.appsmakerdeluxe.chiliwise",
    "de.appsmakerdeluxe.Kavorenza",
    "de.appsmakerdeluxe.stimmivo",
    "de.appsmakerdeluxe.shiftano",
    "de.appsmakerdeluxe.batterynivo",
    "com.appsmakerdeluxe.solitowers",
    "com.appsmakerdeluxe.wallivex",
    "com.appsmakerdeluxe.reframiq",
    "de.appsmakerdeluxe.dialvori",
    "de.appsmakerdeluxe.dialvexa",
    "com.appsmakerdeluxe.niwajori.demo",
    "com.appsmakerdeluxe.tavolunio",
    "com.appsmakerdeluxe.beatskieslite",
    "com.appsmakerdeluxe.mahlvori",
    "com.appsmakerdeluxe.mosaquli",
    "com.appsmakerdeluxe.rotiluma",
    "com.appsmakerdeluxe.petalnori",
    "com.appsmakerdeluxe.herbalunio",
    "com.appsmakerdeluxe.noelstoria",
    "com.appsmakerdeluxe.sirnotethistle",
    "com.appsmakerdeluxe.mrfiletophat",
  ]) assert.match(html, new RegExp(appId.replaceAll(".", "\\.")));
  assert.match(html, /SirNotethistle/);
  assert.match(html, /Mr\. Filetophat – PDF Editor/);
  assert.match(html, /data-app="mrfiletophat"/);
  assert.match(html, /srcset="\/app-icons\/mrfiletophat\.webp"/i);
  assert.match(html, /Noelstoria/);
  assert.match(html, /Tavlurio Backgammon/);
  assert.match(html, /play\.google\.com\/store\/apps\/details\?id=com\.appsmakerdeluxe\.tavlurio/);
  assert.match(html, /GlacierFort/);
  assert.doesNotMatch(html, /GlacierFort: Prolog|Online-Partien sind geplant/);
  assert.match(html, /play\.google\.com\/store\/apps\/details\?id=com\.appsmakerdeluxe\.glacierfortprologue/);
  assert.match(html, /Herbalunio/);
  assert.match(html, /Mosaquli/);
  assert.match(html, /Rotiluma/);
  assert.match(html, /Petalnori/);
  assert.match(html, /Mahlvori/);
  assert.match(html, /Tavolunio/);
  assert.match(html, /Niwajori/);
  assert.match(html, /Lemivo/);
  assert.doesNotMatch(html, /data-app="paginotetrial"|com\.appsmakerdeluxe\.paginotetrial|<h3>PagiNote<\/h3>/i);
  assert.match(html, /Offizielle Store-Grafik/);
  assert.ok(appList.itemListElement.every((item) => !/paginote/i.test(item.name + item.url)));
  assert.match(html, /Stimmivo/);
  assert.match(html, /Shiftano/);
  assert.match(html, /BatteryNivo/);
  assert.doesNotMatch(html, /data-app="pdfpouch"|com\.appsmakerdeluxe\.pdfpouch|<h3>PDFPouch<\/h3>/i);
  assert.match(html, /SoliTowers/);
  assert.match(html, /Wallivex/);
  assert.match(html, /Reframiq/);
  assert.match(html, /Dialvori/);
  assert.match(html, /Dialvexa/);
  assert.match(html, /Wear OS/);
  assert.match(html, /My Love Calculator/);
  assert.doesNotMatch(html, /Recallune/);
  assert.match(html, /ChiliWise/);
  assert.match(html, /Kavorenza/);
  assert.match(html, /wachsende Sammlung/);
  assert.equal((html.match(/href="mailto:support@appsmakerdeluxe\.com"/g) ?? []).length, 2);
  assert.doesNotMatch(html, /appsmakerdeluxe@gmail\.com/);
  // Without hydration, use the visitor's mail app, never a GET to this site.
  const contactForm = html.match(/<form\b[^>]*class="contact-form"[^>]*>/i)?.[0];
  assert.ok(contactForm);
  assert.match(contactForm, /\baction="mailto:support@appsmakerdeluxe\.com"/i);
  assert.match(contactForm, /\bmethod="post"/i);
  assert.match(contactForm, /\benctype="text\/plain"/i);
  assert.match(html, /id="kontakt"/);
  assert.match(html, /id="videos"/);
  const pageIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
  for (const [, target] of html.matchAll(/\bhref="#([^"]+)"/g)) {
    assert.ok(pageIds.has(target), `internal link target #${target} exists`);
  }
  assert.match(html, /https:\/\/www\.youtube\.com\/@AppsMakerDeluxeStudios/);
  const header = html.match(/<header\b[^>]*class="site-header"[^>]*>([\s\S]*?)<\/header>/)?.[1];
  assert.ok(header);
  for (const id of ["arbeiten", "videos", "studio", "kontakt"]) {
    assert.ok(header.includes(`href="#${id}"`), `header links to ${id}`);
    assert.match(html, new RegExp(`<section[^>]*id="${id}"[^>]*tabindex="-1"`, "i"));
  }
  assert.match(header, /header-youtube-btn[\s\S]*href="https:\/\/www\.instagram\.com\/appsmakerdeluxestudios\/"[^>]*class="header-instagram-btn"[^>]*aria-label="Auf Instagram folgen"/);
  const tiktok = "https://www.tiktok.com/@appsmakerdeluxe";
  assert.match(header, /header-instagram-btn[\s\S]*class="header-tiktok-btn"[^>]*aria-label="App-Clips auf TikTok"/);
  assert.equal((html.match(/href="https:\/\/www\.tiktok\.com\/@appsmakerdeluxe"/g) ?? []).length, 3);
  assert.ok(header.includes(`href="${tiktok}"`));
  assert.ok(html.includes(">App-Clips auf TikTok</span>"));
  assert.match(html, /@AppsMakerDeluxeStudios/);
  assert.doesNotMatch(html, /https:\/\/appsmakerdeluxe-studios\.itch\.io/);
  assert.doesNotMatch(html, /itch\.io/i);
  assert.doesNotMatch(html, /appgallery\.huawei\.com/i);
  assert.doesNotMatch(html, /itchio|header-itch-btn|footer-itch-link/);
  assert.match(html, /lang-selector-btn/);
  assert.doesNotMatch(html, /In Vorbereitung/);
  assert.match(html, /og\.png/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape|react-loading-skeleton|formsubmit|Projekt anfragen|App anfragen/i);
});

test("contains all 12 supported languages in translation dictionary", async () => {
  const { SUPPORTED_LANGUAGES, translations } = await import("../app/i18n/translations.ts");
  assert.equal(SUPPORTED_LANGUAGES.length, 12);
  for (const lang of SUPPORTED_LANGUAGES) {
    const dict = translations[lang.code];
    assert.ok(dict, `Translation dictionary for ${lang.code} exists`);
    assert.ok(dict.nav.apps, `nav.apps exists for ${lang.code}`);
    assert.ok(dict.hero.titleLine1, `hero.titleLine1 exists for ${lang.code}`);
    assert.ok(dict.work.filterAll, `work.filterAll exists for ${lang.code}`);
    assert.ok(dict.work.filterWear, `work.filterWear exists for ${lang.code}`);
    assert.equal(dict.apps.colorwupp.name, "ColorWupp");
    assert.equal(dict.apps.colorwupp.highlights.split("|").length, 5);
    assert.ok(dict.apps.colorwupp.description);
    assert.ok(dict.apps.daymigo.name, `daymigo exists for ${lang.code}`);
    assert.ok(dict.apps.lemivo.name, `lemivo exists for ${lang.code}`);
    assert.ok(dict.apps.shiftano.name, `shiftano exists for ${lang.code}`);
    assert.ok(dict.apps.batterynivo.name, `batterynivo exists for ${lang.code}`);
    assert.equal(dict.apps.pdfpouch, undefined);
    assert.ok(dict.apps.solitowers.name, `solitowers exists for ${lang.code}`);
    assert.ok(dict.apps.wallivex.name, `wallivex exists for ${lang.code}`);
    assert.ok(dict.apps.reframiq.name, `reframiq exists for ${lang.code}`);
    assert.ok(dict.apps.dialvori.name, `dialvori exists for ${lang.code}`);
    assert.ok(dict.apps.dialvexa.name, `dialvexa exists for ${lang.code}`);
    assert.ok(dict.apps.mylovecalculator.name, `mylovecalculator exists for ${lang.code}`);
    assert.ok(dict.apps.stimmivo.name, `stimmivo exists for ${lang.code}`);
    assert.ok(dict.apps.niwajoridemo.name, `niwajoridemo exists for ${lang.code}`);
    assert.ok(dict.apps.tavolunio.name, `tavolunio exists for ${lang.code}`);
    assert.ok(dict.apps.mahlvori.name, `mahlvori exists for ${lang.code}`);
    assert.ok(dict.apps.mosaquli.name, `mosaquli exists for ${lang.code}`);
    assert.ok(dict.apps.rotiluma.name, `rotiluma exists for ${lang.code}`);
    assert.ok(dict.apps.petalnori.name, `petalnori exists for ${lang.code}`);
    assert.ok(dict.apps.herbalunio.name, `herbalunio exists for ${lang.code}`);
    assert.ok(dict.apps.brewvori.name, `brewvori exists for ${lang.code}`);
    assert.ok(dict.apps.brewvori.tag, `brewvori tag exists for ${lang.code}`);
    assert.ok(dict.apps.brewvori.description, `brewvori description exists for ${lang.code}`);
    assert.ok(dict.apps.beatskieslite.name, `beatskieslite exists for ${lang.code}`);
    assert.equal(dict.apps.beatskieslite.name, "BeatSkies Lite", `BeatSkies Lite name is localized for ${lang.code}`);
    assert.ok(dict.apps.beatskieslite.tag, `beatskieslite tag exists for ${lang.code}`);
    assert.ok(dict.apps.beatskieslite.description, `beatskieslite description exists for ${lang.code}`);
    assert.ok(dict.apps.noelstoria.name, `noelstoria exists for ${lang.code}`);
    assert.equal(dict.apps.tavlurio.name, "Tavlurio Backgammon", `tavlurio exists for ${lang.code}`);
    assert.ok(dict.apps.tavlurio.tag, `tavlurio tag exists for ${lang.code}`);
    assert.ok(dict.apps.tavlurio.description, `tavlurio description exists for ${lang.code}`);
    assert.ok(dict.apps.tavlurio.availability, `tavlurio availability exists for ${lang.code}`);
    assert.ok(dict.apps.glacierfortprologue.name, `glacierfortprologue exists for ${lang.code}`);
    assert.ok(dict.apps.glacierfortprologue.tag, `glacierfortprologue tag exists for ${lang.code}`);
    assert.ok(dict.apps.glacierfortprologue.description, `glacierfortprologue description exists for ${lang.code}`);
    assert.ok(dict.apps.glacierfortprologue.availability, `glacierfortprologue availability exists for ${lang.code}`);
    assert.ok(dict.apps.noelstoria.tag, `noelstoria tag exists for ${lang.code}`);
    assert.ok(dict.apps.noelstoria.description, `noelstoria description exists for ${lang.code}`);
    assert.ok(dict.apps.sirnotethistle.name, `sirnotethistle exists for ${lang.code}`);
    assert.equal(dict.apps.mrfiletophat.name, "Mr. Filetophat – PDF Editor");
    assert.ok(dict.apps.mrfiletophat.tag);
    assert.ok(dict.apps.mrfiletophat.description);
    assert.equal(dict.apps.mrfiletophat.highlights.split("|").length, 3);
    if (lang.code === "de") {
      assert.match(dict.apps.brewvori.tag, /Kaffee/);
      assert.match(dict.apps.brewvori.description, /Kaffeewissen/);
      assert.match(dict.apps.beatskieslite.tag, /Rhythmus/);
      assert.match(dict.apps.beatskieslite.description, /Hindernissen/);
    }
    if (lang.code === "en") {
      assert.equal(dict.apps.brewvori.tag, "Coffee, made approachable");
      assert.equal(dict.apps.beatskieslite.tag, "Rhythm runner action");
    }
    assert.equal(dict.apps.paginotetrial, undefined);
    assert.ok(dict.nav.videos, `nav.videos exists for ${lang.code}`);
    assert.ok(dict.youtube.titlePrefix, `youtube.titlePrefix exists for ${lang.code}`);
    assert.ok(dict.footer.youtube, `footer.youtube exists for ${lang.code}`);
    assert.ok(dict.statement.quotePrefix, `statement exists for ${lang.code}`);
    assert.ok(dict.contact.form.submitButton, `contact.form.submitButton exists for ${lang.code}`);
  }
});

test("keeps final assets and accessibility safeguards in place", async () => {
  const [page, css, packageJson] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);
  assert.match(page, /className="skip-link"/);
  assert.match(page, /prefers-reduced-motion|reduced-motion/i.test(css) ? /skip-link/ : /$^/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
  await access(new URL("../public/og.png", import.meta.url));
  await access(new URL("../public/logo.webp", import.meta.url));
  await access(new URL("../public/studio-badge.webp", import.meta.url));
  await access(new URL("../public/apps/colorwupp.webp", import.meta.url));
  await access(new URL("../public/apps/lemivo.webp", import.meta.url));
  await assert.rejects(access(new URL("../public/apps/paginotetrial.webp", import.meta.url)));
  await access(new URL("../public/apps/stimmivo.webp", import.meta.url));
  await access(new URL("../public/apps/shiftano.webp", import.meta.url));
  await access(new URL("../public/apps/batterynivo.webp", import.meta.url));
  await assert.rejects(access(new URL("../public/apps/pdfpouch.webp", import.meta.url)));
  await access(new URL("../public/apps/solitowers.webp", import.meta.url));
  await access(new URL("../public/apps/wallivex.webp", import.meta.url));
  await access(new URL("../public/apps/reframiq.webp", import.meta.url));
  await access(new URL("../public/apps/dialvori.webp", import.meta.url));
  await access(new URL("../public/apps/dialvexa.webp", import.meta.url));
  await access(new URL("../public/apps/dialvexa-store.webp", import.meta.url));
  await access(new URL("../public/apps/kavorenza.webp", import.meta.url));
  await access(new URL("../public/apps/kavorenza-store.webp", import.meta.url));
  await access(new URL("../public/apps/niwajoridemo.webp", import.meta.url));
  await access(new URL("../public/apps/tavolunio.webp", import.meta.url));
  await access(new URL("../public/apps/mahlvori.webp", import.meta.url));
  await access(new URL("../public/apps/mosaquli.webp", import.meta.url));
  await access(new URL("../public/apps/rotiluma.webp", import.meta.url));
  await access(new URL("../public/apps/petalnori.webp", import.meta.url));
  await access(new URL("../public/apps/herbalunio.webp", import.meta.url));
  await access(new URL("../public/apps/brewvori-feature.webp", import.meta.url));
  await access(new URL("../public/apps/beatskieslite-feature.webp", import.meta.url));
  await access(new URL("../public/apps/noelstoria-feature.webp", import.meta.url));
  await access(new URL("../public/apps/sirnotethistle-feature.webp", import.meta.url));
  await access(new URL("../public/apps/mrfiletophat-feature.webp", import.meta.url));
  await access(new URL("../public/app-icons/mrfiletophat.webp", import.meta.url));
  await access(new URL("../public/apps/tavlurio.webp", import.meta.url));
  await access(new URL("../public/apps/glacierfort-prologue.webp", import.meta.url));
  await access(new URL("../public/trailer-solitowers.webp", import.meta.url));
  await access(new URL("../public/youtube-avatar.webp", import.meta.url));
  await access(new URL("../public/logo-mark.webp", import.meta.url));
  await access(new URL("../public/favicon.png", import.meta.url));
  await assert.rejects(access(new URL("../app/_sites-preview/SkeletonPreview.tsx", import.meta.url)));
});

test("hero rotating apps pool dynamically includes phone apps and supports hover pause", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /export const HERO_APPS/);
  assert.match(page, /onMouseEnter=\{.*setIsPaused\(true\)/);
  assert.match(page, /onMouseLeave=\{.*setIsPaused\(false\)/);
  assert.match(page, /10000/);
  assert.match(page, /phone phone-back/);
  assert.match(page, /phone phone-main/);
});

test("includes the bilingual BrewVori privacy page in the Pages source", async () => {
  const page = await readFile(new URL("../public/brewvori-privacy/index.html", import.meta.url), "utf8");
  assert.match(page, /rel="canonical" href="https:\/\/appsmakerdeluxe\.com\/brewvori-privacy\/"/i);
  assert.match(page, /com\.appsmakerdeluxe\.brewvori/);
  assert.match(page, /com\.appsmakerdeluxe\.brewvoripro/);
  assert.match(page, /<section id="de"/);
  assert.match(page, /<section id="en"/);
  assert.match(page, /Google Play Free version of BrewVori displays ads through Google AdMob/i);
  assert.match(page, /BrewVori Pro does not include ad SDKs or display ads/i);
});

test("includes canonical metadata on the Tavlurio privacy page", async () => {
  const page = await readFile(new URL("../public/tavlurio-backgammon-privacy/index.html", import.meta.url), "utf8");
  assert.match(page, /rel="canonical" href="https:\/\/appsmakerdeluxe\.com\/tavlurio-backgammon-privacy\/"/i);
});

test("impressum omits phone number and switches seasonal themes dynamically", async () => {
  const page = await readFile(new URL("../public/impressum/index.html", import.meta.url), "utf8");
  assert.doesNotMatch(page, /<html[^>]+data-season=/i);
  assert.doesNotMatch(page, /tel:|1814616|Telefon|Telephone/i);
  assert.match(page, /<script src="\/datenschutz\/season\.js"><\/script>/);
  for (const season of ["winter", "spring", "summer", "autumn", "christmas", "new-year", "easter", "halloween"]) {
    assert.match(page, new RegExp(`\\[data-season="${season}"\\]`));
  }
  assert.match(page, /mailto:support@appsmakerdeluxe\.com/);
});

test("publishes a host-wide sitemap and crawlable robots policy", async () => {
  const sitemap = await readFile(new URL("../public/sitemap.xml", import.meta.url), "utf8");
  const urls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]);
  assert.equal(urls.length, 41);
  assert.equal(new Set(urls).size, urls.length);
  assert.ok(urls.includes("https://appsmakerdeluxe.github.io/"));
  assert.ok(urls.includes("https://appsmakerdeluxe.github.io/BeatSkies-privacy/"));
  assert.ok(urls.includes("https://appsmakerdeluxe.github.io/Kavorenza-Privacy/"));
  for (const language of ["en", "es", "fr", "pt"]) {
    assert.ok(urls.includes(`https://appsmakerdeluxe.github.io/glacierfort-privacy/${language}/`));
  }
  assert.ok(urls.includes("https://appsmakerdeluxe.github.io/brewvori-privacy/"));
  assert.ok(urls.includes("https://appsmakerdeluxe.github.io/tavlurio-backgammon-privacy/"));
  assert.ok(urls.every((url) => new URL(url).origin === "https://appsmakerdeluxe.github.io"));
  assert.ok(urls.every((url) => !url.includes("?theme=")));

  const robots = await readFile(new URL("../public/robots.txt", import.meta.url), "utf8");
  assert.match(robots, /^User-agent: \*\s+Allow: \/\s+Sitemap: https:\/\/appsmakerdeluxe\.github\.io\/sitemap\.xml\s*$/);
});


test("links every catalog card to the app dialog and keeps its store CTA", async () => {
  const { appHighlights, detailCopy } = await import("../app/app-details.ts");
  const { SUPPORTED_LANGUAGES, translations } = await import("../app/i18n/translations.ts");
  assert.deepEqual(Object.keys(appHighlights).sort(), Object.keys(translations.de.apps).sort());
  for (const [de, en] of Object.values(appHighlights)) {
    assert.ok(de.split("|").length > 1 && en.split("|").length > 1);
  }
  for (const { code } of SUPPORTED_LANGUAGES) assert.equal(detailCopy[code].length, 3);
  const html = await (await render()).text();
  assert.equal((html.match(/data-app="/g) ?? []).length, 36);
  assert.equal((html.match(/aria-haspopup="dialog"/g) ?? []).length, 36);
  assert.equal((html.match(/data-app="chiliwise"/g) ?? []).length, 1);
  assert.equal((html.match(/data-app="colorwupp"/g) ?? []).length, 1);
  assert.equal((html.match(/data-app="mrfiletophat"/g) ?? []).length, 1);
  assert.match(html, /\/apps\/colorwupp\.webp/);
  assert.doesNotMatch(html, /class="mobile-spotlight"|has-mobile-spotlight/);
  assert.match(html, /<dialog[^>]+aria-labelledby="app-detail-title"/);
  assert.equal((html.match(/class="app-card-actions"/g) ?? []).length, 36);
});
