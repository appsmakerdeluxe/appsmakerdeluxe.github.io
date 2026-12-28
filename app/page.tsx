/* Pre-compressed local WebP assets are used directly for predictable vinext output. */
/* eslint-disable @next/next/no-img-element */
"use client";

import React from "react";
import { appHighlights, detailCopy } from "./app-details";
import ContactForm, { RECIPIENT_EMAIL } from "./ContactForm";
import { studioPrivacyCopy, studioPrivacyHref } from "./studio-privacy-copy";
import LanguageSelector from "./components/LanguageSelector";
import SeasonalDecor from "./components/SeasonalDecor";
import { LanguageProvider, useLanguage } from "./i18n/LanguageContext";

// Localized PagiNote 2.0 previews reflect actual captured app UI, not all website languages.
const PAGINOTE_PREVIEW_IMAGES: Partial<Record<string, string>> = {
  de: "/apps/paginotetrial.webp", en: "/apps/paginotetrial-en.webp",
  fr: "/apps/paginotetrial-fr.webp", es: "/apps/paginotetrial-es.webp",
  it: "/apps/paginotetrial-it.webp", pt: "/apps/paginotetrial-pt.webp",
};
function appPreviewImage(meta: {key: string; image: string}, language: string) {
  return meta.key === "paginotetrial"
    ? (PAGINOTE_PREVIEW_IMAGES[language] ?? "/apps/paginotetrial-brand.webp")
    : meta.image;
}

const RIFTIVO3D_PROMO_LABEL: Record<string,string> = {
  "de": "Offizielle Store-Grafik",
  "en": "Official store illustration",
  "fr": "Illustration officielle de la boutique",
  "es": "Ilustración oficial de la tienda",
  "ar": "الرسم التوضيحي الرسمي للمتجر",
  "fa": "تصویرسازی رسمی فروشگاه",
  "ja": "公式ストア用イラスト",
  "zh": "官方商店宣传图",
  "it": "Illustrazione ufficiale dello store",
  "pt": "Ilustração oficial da loja",
  "ru": "Официальная иллюстрация для магазина",
  "tr": "Resmî mağaza görseli"
};

const YOUTUBE_CHANNEL_URL = "https://www.youtube.com/@AppsMakerDeluxeStudios";
const INSTAGRAM_PROFILE_URL = "https://www.instagram.com/appsmakerdeluxestudios/";
const INSTAGRAM_FOLLOW_LABEL = {
  de: "Auf Instagram folgen", en: "Follow on Instagram", fr: "Suivre sur Instagram",
  es: "Seguir en Instagram", ar: "تابعنا على إنستغرام", fa: "ما را در اینستاگرام دنبال کنید",
  ja: "Instagramでフォロー", zh: "在 Instagram 上关注", it: "Seguici su Instagram",
  pt: "Seguir no Instagram", ru: "Подписаться в Instagram", tr: "Instagram’da takip et",
};

const TIKTOK_PROFILE_URL = "https://www.tiktok.com/@appsmakerdeluxe";
const TIKTOK_FOLLOW_LABEL = {
  de: "App-Clips auf TikTok", en: "App clips on TikTok", fr: "Clips d’apps sur TikTok",
  es: "Clips de apps en TikTok", ar: "مقاطع التطبيقات على تيك توك", fa: "ویدیوهای برنامه‌ها در تیک‌تاک",
  ja: "TikTokでアプリ動画を見る", zh: "在 TikTok 上观看应用短片", it: "Clip delle app su TikTok",
  pt: "Clipes de apps no TikTok", ru: "Ролики о приложениях в TikTok", tr: "TikTok’ta uygulama videoları",
};

let cancelHeroScroll = () => {};

function animateHeroScroll(section: HTMLElement) {
  cancelHeroScroll();
  const root = document.scrollingElement ?? document.documentElement;
  const start = window.scrollY;
  const target = Math.max(0, Math.min(root.scrollHeight - root.clientHeight, start + section.getBoundingClientRect().top));
  const distance = target - start;
  if (Math.abs(distance) < 1 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    section.scrollIntoView({ behavior: "instant", block: "start" });
    return;
  }

  const duration = Math.min(440, Math.max(280, Math.abs(distance) / 8));
  const inputs = ["pointerdown", "touchstart", "touchmove", "wheel", "keydown", "pagehide"];
  const started = performance.now();
  let frame = 0;
  let active = true;
  const stop = () => {
    active = false;
    window.cancelAnimationFrame(frame);
    for (const input of inputs) window.removeEventListener(input, stop, true);
    if (cancelHeroScroll === stop) cancelHeroScroll = () => {};
  };
  const step = (now: number) => {
    if (!active) return;
    const t = Math.max(0, Math.min(1, (now - started) / duration));
    const eased = 1 - (1 - t) ** 3;
    window.scrollTo({ top: start + distance * eased, behavior: "instant" });
    if (t < 1) frame = window.requestAnimationFrame(step);
    else stop();
  };
  cancelHeroScroll = stop;
  for (const input of inputs) window.addEventListener(input, stop, { capture: true, passive: true });
  frame = window.requestAnimationFrame(step);
}

function jumpToSection(event: React.MouseEvent<HTMLAnchorElement>) {
  if (
    event.defaultPrevented || event.button !== 0 ||
    event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
  ) return;

  const hash = event.currentTarget.hash;
  const section = document.getElementById(hash.slice(1));
  if (!section) return;

  event.preventDefault();
  cancelHeroScroll();
  const isSkipLink = event.currentTarget.classList.contains("skip-link");
  if (isSkipLink || event.detail === 0) section.focus({ preventScroll: true });

  // Prevent native fragment navigation from moving the page again after the jump.
  if (!isSkipLink && (hash === "#top" || event.currentTarget.closest(".hero-actions"))) {
    animateHeroScroll(section);
  } else {
    section.scrollIntoView({ behavior: "instant", block: "start" });
  }
}

function InstagramIcon({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" className="shrink-0">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}


function TikTokIcon({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true" className="shrink-0">
      <path d="M16.5 2h-3.3v13.6a2.8 2.8 0 1 1-2.8-2.8c.3 0 .6 0 .9.1V9.6a6.1 6.1 0 1 0 5.2 6V8.4a7.6 7.6 0 0 0 4.5 1.5V6.6A4.6 4.6 0 0 1 16.5 2Z" />
    </svg>
  );
}

const ALL_APPS_META = [
  {
    key: "colorwupp" as const,
    image: "/apps/colorwupp.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.colorwupp",
    tone: "coral wide",
    category: "phone" as const,
  },
  {
    key: "daymigo" as const,
    image: "/apps/daymigo.webp",
    url: "https://play.google.com/store/apps/details?id=de.appsmakerdeluxe.daymigo",
    tone: "mint",
    category: "phone" as const,
  },
  {
    key: "lemivo" as const,
    image: "/apps/lemivo.webp",
    url: "https://play.google.com/store/apps/details?id=de.appsmakerdeluxe.lemivo",
    tone: "emerald",
    category: "phone" as const,
  },
  {
    key: "dialvori" as const,
    image: "/apps/dialvori.webp",
    url: "https://play.google.com/store/apps/details?id=de.appsmakerdeluxe.dialvori",
    tone: "cyber",
    category: "wearos" as const,
  },
  {
    key: "dialvexa" as const,
    image: "/apps/dialvexa-store.webp",
    url: "https://play.google.com/store/apps/details?id=de.appsmakerdeluxe.dialvexa",
    tone: "titanium",
    category: "wearos" as const,
  },
  {
    key: "riftivo" as const,
    image: "/apps/riftivo-store-2026-08.webp",
    url: "https://play.google.com/store/apps/details?id=de.appsmakerdeluxe.riftivo",
    tone: "blue wide",
    category: "phone" as const,
  },
  {
    key: "riftivo3d" as const,
    image: "/apps/riftivo3d.webp",
    url: "https://play.google.com/store/apps/details?id=de.appsmakerdeluxe.riftivo3d",
    tone: "lime wide riftivo3d-promo",
    category: "phone" as const,
  },
  {
    key: "mylovecalculator" as const,
    image: "/apps/mylovecalculator.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.mylovecalculator",
    tone: "rose",
    category: "phone" as const,
  },
  {
    key: "buymorrow" as const,
    image: "/apps/buymorrow.webp",
    url: "https://play.google.com/store/apps/details?id=de.appsmakerdeluxe.buymorrow",
    tone: "amber",
    category: "phone" as const,
  },
  {
    key: "storivio" as const,
    image: "/apps/storivio.webp",
    url: "https://play.google.com/store/apps/details?id=de.appsmakerdeluxe.storivio",
    tone: "green",
    category: "phone" as const,
  },
  {
    key: "everago" as const,
    image: "/apps/everago.webp",
    url: "https://play.google.com/store/apps/details?id=de.appsmakerdeluxe.everago",
    tone: "violet",
    category: "phone" as const,
  },
  {
    key: "callblockerplus" as const,
    image: "/apps/call-blocker-plus.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.callblockerplus",
    tone: "coral",
    category: "phone" as const,
  },
  {
    key: "indexgenie" as const,
    image: "/apps/indexgenie.webp",
    url: "https://play.google.com/store/apps/details?id=com.draven.indexgenie",
    tone: "cyan",
    category: "phone" as const,
  },
  {
    key: "luxcue" as const,
    image: "/apps/luxcue.webp",
    url: "https://play.google.com/store/apps/details?id=de.appsmakerdeluxe.luxcue",
    tone: "gold",
    category: "phone" as const,
  },
  {
    key: "chiliwise" as const,
    image: "/apps/chiliwise.webp",
    url: "https://play.google.com/store/apps/details?id=de.appsmakerdeluxe.chiliwise",
    tone: "red",
    category: "phone" as const,
  },
  {
    key: "kavorenza" as const,
    image: "/apps/kavorenza-store.webp",
    url: "https://play.google.com/store/apps/details?id=de.appsmakerdeluxe.Kavorenza",
    tone: "indigo",
    category: "phone" as const,
  },
  {
    key: "paginotetrial" as const,
    image: "/apps/paginotetrial.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.paginotetrial",
    tone: "paginote",
    category: "phone" as const,
  },
  {
    key: "stimmivo" as const,
    image: "/apps/stimmivo.webp",
    url: "https://play.google.com/store/apps/details?id=de.appsmakerdeluxe.stimmivo",
    tone: "purple",
    category: "phone" as const,
  },
  {
    key: "shiftano" as const,
    image: "/apps/shiftano.webp",
    url: "https://play.google.com/store/apps/details?id=de.appsmakerdeluxe.shiftano",
    tone: "blue",
    category: "phone" as const,
  },
  {
    key: "batterynivo" as const,
    image: "/apps/batterynivo.webp",
    url: "https://play.google.com/store/apps/details?id=de.appsmakerdeluxe.batterynivo",
    tone: "emerald",
    category: "phone" as const,
  },
  {
    key: "pdfpouch" as const,
    image: "/apps/pdfpouch.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.pdfpouch",
    tone: "coral",
    category: "phone" as const,
  },
  {
    key: "solitowers" as const,
    image: "/apps/solitowers.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.solitowers",
    tone: "emerald",
    category: "phone" as const,
  },
  {
    key: "wallivex" as const,
    image: "/apps/wallivex.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.wallivex",
    tone: "emerald",
    category: "phone" as const,
  },
  {
    key: "reframiq" as const,
    image: "/apps/reframiq.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.reframiq",
    tone: "indigo",
    category: "phone" as const,
  },
  {
    key: "niwajoridemo" as const,
    image: "/apps/niwajoridemo.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.niwajori.demo",
    tone: "rose",
    category: "phone" as const,
  },
  {
    key: "tavolunio" as const,
    image: "/apps/tavolunio.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.tavolunio",
    tone: "amber",
    category: "phone" as const,
  },
  {
    key: "mahlvori" as const,
    image: "/apps/mahlvori.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.mahlvori",
    tone: "emerald",
    category: "phone" as const,
  },
  {
    key: "mosaquli" as const,
    image: "/apps/mosaquli.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.mosaquli",
    tone: "cyan",
    category: "phone" as const,
  },
  {
    key: "rotiluma" as const,
    image: "/apps/rotiluma.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.rotiluma",
    tone: "amber",
    category: "phone" as const,
  },
  {
    key: "petalnori" as const,
    image: "/apps/petalnori.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.petalnori",
    tone: "emerald",
    category: "phone" as const,
  },
  {
    key: "herbalunio" as const,
    image: "/apps/herbalunio.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.herbalunio",
    tone: "emerald",
    category: "phone" as const,
  },
  {
    key: "brewvori" as const,
    image: "/apps/brewvori-feature.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.brewvori",
    tone: "amber wide",
    category: "phone" as const,
  },
  {
    key: "beatskieslite" as const,
    image: "/apps/beatskieslite-feature.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.beatskieslite",
    tone: "cyber wide",
    category: "phone" as const,
  },
  {
    key: "noelstoria" as const,
    image: "/apps/noelstoria-feature.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.noelstoria",
    tone: "gold wide",
    category: "phone" as const,
  },
  {
    key: "tavlurio" as const,
    image: "/apps/tavlurio.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.tavlurio",
    tone: "gold",
    category: "phone" as const,
  },
  {
    key: "glacierfortprologue" as const,
    image: "/apps/glacierfort-prologue.webp",
    url: "https://play.google.com/store/apps/details?id=com.appsmakerdeluxe.glacierfortprologue",
    tone: "blue wide",
    category: "phone" as const,
  },
];

// Temporarily withdraw PagiNote from public promotion; retain its source and legal pages.
const APPS_META = ALL_APPS_META.filter((app) => app.key !== "paginotetrial");

const initialBackApp = APPS_META.find((a) => a.key === "everago")!;
const initialMainApp = APPS_META.find((a) => a.key === "daymigo")!;
const otherHeroApps = APPS_META.filter(
  (a) =>
    a.category === "phone" &&
    Boolean(a.url) &&
    !a.tone.includes("wide") &&
    a.key !== "everago" &&
    a.key !== "daymigo"
);

export const HERO_APPS = [initialBackApp, initialMainApp, ...otherHeroApps];

const mobileAppIcons = new Set<string>(["batterynivo", "beatskieslite", "brewvori", "buymorrow", "callblockerplus", "chiliwise", "daymigo", "dialvexa", "dialvori", "everago", "glacierfortprologue", "herbalunio", "indexgenie", "kavorenza", "lemivo", "luxcue", "mahlvori", "mosaquli", "mylovecalculator", "niwajoridemo", "noelstoria", "paginotetrial", "pdfpouch", "petalnori", "reframiq", "riftivo", "riftivo3d", "rotiluma", "shiftano", "solitowers", "stimmivo", "storivio", "tavlurio", "tavolunio", "wallivex"]);
const catalogCopy: Record<string, readonly [string, string]> = {
  de: ["Apps suchen", "Keine passenden Apps gefunden."],
  en: ["Search apps", "No matching apps found."],
  fr: ["Rechercher des apps", "Aucune app trouvée."],
  es: ["Buscar apps", "No hay apps que coincidan."],
  it: ["Cerca app", "Nessuna app trovata."],
  pt: ["Pesquisar apps", "Nenhum app encontrado."],
  ar: ["البحث عن تطبيقات", "لم يتم العثور على تطبيقات."],
  fa: ["جستجوی برنامه‌ها", "برنامه‌ای پیدا نشد."],
  ja: ["アプリを検索", "該当するアプリはありません。"],
  zh: ["搜索应用", "未找到匹配的应用。"],
  ru: ["Поиск приложений", "Ничего не найдено."],
  tr: ["Uygulama ara", "Eşleşen uygulama bulunamadı."],
};

function PortfolioView() {
  const { t, isRtl, language } = useLanguage();
  const privacy = studioPrivacyCopy[language];
  const [detailKey, setDetailKey] = React.useState<string | null>(null);
  const dialogRef = React.useRef<HTMLDialogElement>(null);

  const detailsMeta = APPS_META.find((meta) => meta.key === detailKey);
  const detailsApp = detailsMeta && t.apps[detailsMeta.key];
  const labels = detailCopy[language] ?? detailCopy.en;

  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (detailsMeta && !dialog.open) dialog.showModal();
    else if (!detailsMeta && dialog.open) dialog.close();
  }, [detailsMeta]);

  function openDetails(key: string) { setDetailKey(key); }
  function closeDetails() { setDetailKey(null); }

  const [query, setQuery] = React.useState("");
  const [filter, setFilter] = React.useState<"all" | "phone" | "wearos">("all");
  const [heroIndex, setHeroIndex] = React.useState(0);
  const [isFading, setIsFading] = React.useState(false);
  const [isPaused, setIsPaused] = React.useState(false);
  const [isVideoActive, setIsVideoActive] = React.useState(false);
  const [isVideoRequested, setIsVideoRequested] = React.useState(false);

  React.useEffect(() => {
    if (isPaused || HERO_APPS.length < 2) return;

    let fadeTimeout: NodeJS.Timeout | null = null;
    const interval = setInterval(() => {
      setIsFading(true);
      fadeTimeout = setTimeout(() => {
        setHeroIndex((prev) => (prev + 2) % HERO_APPS.length);
        setIsFading(false);
      }, 400);
    }, 10000);

    return () => {
      clearInterval(interval);
      if (fadeTimeout) clearTimeout(fadeTimeout);
    };
  }, [isPaused]);

  const backApp = HERO_APPS[heroIndex % HERO_APPS.length];
  const mainApp = HERO_APPS[(heroIndex + 1) % HERO_APPS.length];
  const backAppName = t.apps[backApp.key]?.name ?? backApp.key;
  const mainAppName = t.apps[mainApp.key]?.name ?? mainApp.key;

  const normalizeSearch = (value: string) => value.normalize("NFKD")
    .replace(/\p{Mark}/gu, "").toLowerCase();
  const search = normalizeSearch(query.trim());
  const copy = catalogCopy[language] ?? catalogCopy.en;

  const visibleApps = APPS_META.filter((meta) => {
    if (filter !== "all" && meta.category !== filter) return false;
    const app = t.apps[meta.key];
    return !search || normalizeSearch(`${app.name} ${app.tag} ${app.description}`).includes(search);
  });
  const appListSchema = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: t.work.subtitle,
    itemListElement: APPS_META.filter((app) => app.url).map((app, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: t.apps[app.key]?.name ?? app.key,
      url: app.url,
    })),
  };

  return (
    <main>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(appListSchema) }}
      />
      <a className="skip-link" href="#main-content" onClick={jumpToSection}>
        {t.nav.skipLink}
      </a>
      <header className="site-header" aria-label="Hauptnavigation">
        <a
          className="brand"
          href="#top"
          onClick={jumpToSection}
          aria-label="AppsMakerDeluxe Studios – Startseite"
        >
          <img
            src="/logo.webp"
            alt="AppsMakerDeluxe Studios Logo"
            className="brand-logo"
            width="220"
            height="46"
          />
        </a>
        <nav className="desktop-nav" aria-label="Seitennavigation">
          <a href="#arbeiten" onClick={jumpToSection}>{t.nav.apps}</a>
          <a href="#videos" onClick={jumpToSection}>{t.nav.videos}</a>
          <a href="#studio" onClick={jumpToSection}>{t.nav.studio}</a>
          <a href="#kontakt" onClick={jumpToSection}>{t.nav.contact}</a>
        </nav>
        <div className="header-right-group">
          <a
            href={YOUTUBE_CHANNEL_URL}
            target="_blank"
            rel="noreferrer"
            className="header-youtube-btn"
            aria-label={t.youtube.headerAria}
            title={t.youtube.headerAria}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
              <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
            </svg>
          </a>
          <a
            href={INSTAGRAM_PROFILE_URL}
            target="_blank"
            rel="noreferrer"
            className="header-instagram-btn"
            aria-label={INSTAGRAM_FOLLOW_LABEL[language]}
            title={INSTAGRAM_FOLLOW_LABEL[language]}
          >
            <InstagramIcon size={20} />
          </a>
          <a
            href={TIKTOK_PROFILE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="header-tiktok-btn"
            aria-label={TIKTOK_FOLLOW_LABEL[language]}
            title={TIKTOK_FOLLOW_LABEL[language]}
          >
            <TikTokIcon size={20} />
          </a>
          <LanguageSelector />
          <a className="header-cta" href="#arbeiten" onClick={jumpToSection}>
            {t.nav.discoverCta} <span aria-hidden="true">↓</span>
          </a>
        </div>
      </header>

      <section className="hero" id="top" tabIndex={-1}>
        <SeasonalDecor />
        <div className="hero-glow glow-one" aria-hidden="true" />
        <div className="hero-glow glow-two" aria-hidden="true" />
        <div className="eyebrow">
          <span /> {t.hero.eyebrow}
        </div>
        <div className="hero-grid" id="main-content" tabIndex={-1}>
          <div className="hero-copy">
            <h1>
              {t.hero.titleLine1}
              <br />
              <span>{t.hero.titleLine2}</span>
            </h1>
            <p className="hero-lead">{t.hero.lead}</p>
            <div className="hero-actions">
              <a className="button primary" href="#arbeiten" onClick={jumpToSection}>
                {t.hero.exploreApps} <span aria-hidden="true">↓</span>
              </a>
              <a className="button ghost" href="#kontakt" onClick={jumpToSection}>
                {t.hero.contactUs} <span aria-hidden="true">↓</span>
              </a>
            </div>
            <div className="hero-proof" aria-label="Qualitätsmerkmale">
              <span>
                <i /> {t.hero.badge1}
              </span>
              <span>
                <i /> {t.hero.badge2}
              </span>
              <span>
                <i /> {t.hero.badge3}
              </span>
            </div>
          </div>
          <div
            className="hero-visual"
            aria-label="Auswahl realer App-Oberflächen"
            onMouseEnter={() => setIsPaused(true)}
            onMouseLeave={() => setIsPaused(false)}
          >
            <div className="orbit orbit-one" aria-hidden="true" />
            <div className="orbit orbit-two" aria-hidden="true" />
            <a
              href={backApp.url}
              target="_blank"
              rel="noreferrer"
              className={`phone phone-back ${isFading ? "fading" : ""}`}
              aria-label={`${backAppName} ${t.work.openPlayStoreAria}`}
            >
              <img
                src={backApp.image}
                alt={
                  backApp.key === "everago"
                    ? t.hero.backAppAlt
                    : `${t.work.screenshotAltPrefix} ${backAppName}`
                }
              />
            </a>
            <a
              href={mainApp.url}
              target="_blank"
              rel="noreferrer"
              className={`phone phone-main ${isFading ? "fading" : ""}`}
              aria-label={`${mainAppName} ${t.work.openPlayStoreAria}`}
            >
              <img
                src={mainApp.image}
                alt={
                  mainApp.key === "daymigo"
                    ? t.hero.mainAppAlt
                    : `${t.work.screenshotAltPrefix} ${mainAppName}`
                }
              />
            </a>
          </div>
        </div>
        <div className="scroll-cue" aria-hidden="true">
          <span>{t.hero.scroll}</span>
          <i />
        </div>
      </section>

      <section className="section work" id="arbeiten" tabIndex={-1}>
        <div className="section-head reveal">
          <div>
            <div className="eyebrow">
              <span /> {t.work.eyebrow}
            </div>
            <h2>
              {t.work.titlePrefix}
              <br />
              <em>{t.work.titleEmphasis}</em>
            </h2>
          </div>
          <div>
            <p>{t.work.subtitle}</p>
          </div>
        </div>
        <div className="catalog-controls">
          <div className="catalog-search">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" stroke="currentColor" strokeWidth="2"/><path d="m16 16 4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
            <input id="catalog-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={copy[0]} aria-label={copy[0]} />
          </div>
          <div className="category-filters" role="group" aria-label={t.work.filterAll}>
              <button
                type="button"
                aria-pressed={filter === "all"}
                className={`filter-pill ${filter === "all" ? "active" : ""}`}
                onClick={() => setFilter("all")}
              >
                {t.work.filterAll}
                <span className="pill-count">{APPS_META.length}</span>
              </button>
              <button
                type="button"
                aria-pressed={filter === "phone"}
                className={`filter-pill ${filter === "phone" ? "active" : ""}`}
                onClick={() => setFilter("phone")}
              >
                {t.work.filterPhone}
                <span className="pill-count">
                  {APPS_META.filter((a) => a.category === "phone").length}
                </span>
              </button>
              <button
                type="button"
                aria-pressed={filter === "wearos"}
                className={`filter-pill ${filter === "wearos" ? "active" : ""}`}
                onClick={() => setFilter("wearos")}
              >
                <span className="desktop-filter-name">{t.work.filterWear}</span><span className="mobile-filter-name">Wear OS</span>
                <span className="pill-count">
                  {APPS_META.filter((a) => a.category === "wearos").length}
                </span>
              </button>
            </div>
        </div>
        <div className="visually-hidden" role="status">{visibleApps.length} {t.work.filterAll}</div>
        {!visibleApps.length && <p className="catalog-empty">{copy[1]}</p>}
        <div className="app-grid">
          {visibleApps.map((meta, index) => {
            const app = t.apps[meta.key];
            return (
              <article
                className={`app-card ${meta.category === "wearos" ? "wear-card" : index < 3 ? "featured" : "compact"} ${
                  meta.tone
                }`}
                key={meta.key}
                data-app={meta.key}
              >
                <div className="app-image-wrap">
                  <picture>
                    {mobileAppIcons.has(meta.key) && <source media="(max-width: 720px)" srcSet={`/app-icons/${meta.key}.webp`} />}
                    <img src={appPreviewImage(meta, language)} alt="" loading={index > 1 ? "lazy" : "eager"} />
                  </picture>
                  <span className="app-index" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                  {meta.category === "wearos" && <span className="platform-pill">Wear OS</span>}
                  {meta.key === "riftivo3d" && <span className="app-promo-label">{RIFTIVO3D_PROMO_LABEL[language]}</span>}
                </div>
                <div className="app-info">
                  <div className="app-tag">{app.tag}</div>
                  <h3>{app.name}</h3>
                  <p>{app.description}</p>
                  {meta.url ? (
                    <div className="app-card-actions">
                      <a
                        href={meta.url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`${app.name} ${t.work.openPlayStoreAria}`}
                      >
                        <span>{t.work.playStoreButton}</span>
                        <span aria-hidden="true">{isRtl ? "↖" : "↗"}</span>
                      </a>
                    </div>
                  ) : (
                    <span className="app-availability">{app.availability}</span>
                  )}
                  <button type="button" className="app-open-details" onClick={() => openDetails(meta.key)}
                    aria-label={`${app.name}: ${labels[0]}`} aria-haspopup="dialog">
                    {labels[0]} <span aria-hidden="true">{isRtl ? "←" : "→"}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <dialog ref={dialogRef} className="app-detail-dialog" aria-labelledby="app-detail-title"
        onCancel={(event) => { event.preventDefault(); closeDetails(); }}
        onClick={(event) => { if (event.target === event.currentTarget) closeDetails(); }}>
        {detailsMeta && detailsApp && (
          <div className="app-detail-shell">
            <div className="app-detail-bar">
              <span>{detailsMeta.category === "wearos" ? "Wear OS" : "Android"}</span>
              <button type="button" className="app-detail-close" aria-label={labels[1]} onClick={closeDetails} autoFocus>
                <span aria-hidden="true">×</span>
              </button>
            </div>
            <div className="app-detail-scroll" key={detailsMeta.key}>
              <div className="app-detail-content">
                <div className="app-detail-copy">
                  <div className="app-detail-heading">
                    {mobileAppIcons.has(detailsMeta.key) && <img className="app-detail-icon"
                      src={`/app-icons/${detailsMeta.key}.webp`} width={64} height={64} alt="" />}
                    <div>
                      <p className="app-detail-tag">{detailsApp.tag}</p>
                      <h2 id="app-detail-title">{detailsApp.name}</h2>
                    </div>
                  </div>
                  <p className="app-detail-lead">{detailsApp.description}</p>
                  <h3>{labels[2]}</h3>
                  <ul lang={detailsApp.highlights ? language : language === "de" ? "de" : "en"}
                    dir={detailsApp.highlights && isRtl ? "rtl" : "ltr"}>
                    {(detailsApp.highlights ?? appHighlights[detailsMeta.key][language === "de" ? 0 : 1]).split("|").map((highlight) =>
                      <li key={highlight}><span aria-hidden="true">✓</span>{highlight}</li>
                    )}
                  </ul>
                </div>
                <figure className={`app-detail-visual ${detailsMeta.tone}`}>
                  <div className="app-image-wrap">
                    <img src={appPreviewImage(detailsMeta, language)} alt={detailsMeta.key === "paginotetrial" ? `${detailsApp.name} · ${detailsApp.tag}` : detailsMeta.key === "riftivo3d" ? `${detailsApp.name} · ${RIFTIVO3D_PROMO_LABEL[language]}` : `${t.work.screenshotAltPrefix} ${detailsApp.name}`} />
                  </div>
                  {detailsMeta.key === "riftivo3d" && <figcaption className="app-promo-caption">{RIFTIVO3D_PROMO_LABEL[language]}</figcaption>}
                </figure>
              </div>
            </div>
            <div className="app-detail-footer">
              {detailsMeta.url && <a className="app-detail-play" href={detailsMeta.url} target="_blank" rel="noreferrer">
                {t.work.playStoreButton} <span aria-hidden="true">{isRtl ? "↖" : "↗"}</span>
              </a>}
            </div>
          </div>
        )}
      </dialog>

      <section className="section youtube-section" id="videos" tabIndex={-1}>
        <div className="section-head reveal">
          <div>
            <div className="eyebrow">
              <span className="eyebrow-red" /> {t.youtube.eyebrow}
            </div>
            <h2>
              {t.youtube.titlePrefix}
              <br />
              <em>{t.youtube.titleEmphasis}</em>
            </h2>
          </div>
          <div>
            <p>{t.youtube.lead}</p>
          </div>
        </div>

        <div className="youtube-showcase">
          <div className="trailer-card">
            {!isVideoActive && <div className="studio-video-privacy-note"><p id="video-privacy-notice">{privacy[1]} {" "}<a href={studioPrivacyHref(language)}>{privacy[0]}</a></p></div>}
            {isVideoRequested && !isVideoActive ? (
              <div className="studio-video-consent" role="group" aria-describedby="video-privacy-notice">
                <button type="button" className="button primary" onClick={() => { setIsVideoRequested(false); setIsVideoActive(true); }}>{privacy[2]}</button>
                <button type="button" className="button ghost" onClick={() => setIsVideoRequested(false)}>{privacy[3]}</button>
              </div>
            ) : isVideoActive ? (
              <div className="trailer-embed-wrap">
                <iframe
                  src="https://www.youtube-nocookie.com/embed/yG09FU7UE8k?autoplay=1&rel=0"
                  title={t.youtube.trailerTitle}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  className="trailer-iframe"
                />
                <button
                  type="button"
                  className="trailer-close-btn"
                  onClick={() => { setIsVideoActive(false); setIsVideoRequested(false); }}
                  aria-label={t.youtube.closeTrailer}
                >
                  ✕ {t.youtube.closeTrailer}
                </button>
              </div>
            ) : (
              <div
                className="trailer-preview"
                role="button"
                tabIndex={0}
                onClick={() => setIsVideoRequested(true)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setIsVideoRequested(true);
                  }
                }}
                aria-label={t.youtube.playTrailerAria}
              >
                <img
                  src="/trailer-solitowers.webp"
                  alt={`${t.youtube.trailerTitle} – ${t.youtube.badgeTrailer}`}
                  className="trailer-thumb"
                  loading="lazy"
                  width="1280"
                  height="720"
                />
                <div className="trailer-overlay">
                  <div className="trailer-top-badges">
                    <span className="badge-yt-pill">
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
                        <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
                      </svg>
                      {t.youtube.badgeTrailer}
                    </span>
                    <span className="badge-duration">0:33</span>
                  </div>

                  <div className="trailer-play-button" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="34" height="34" fill="currentColor">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  </div>

                  <div className="trailer-info-bar">
                    <div className="trailer-info-text">
                      <span className="trailer-label">{t.youtube.badgeTrailer}</span>
                      <h3 className="trailer-headline">{t.youtube.trailerTitle}</h3>
                      <p className="trailer-subline">{t.youtube.trailerSubtitle}</p>
                    </div>
                    <span className="trailer-cta-hint">
                      {t.youtube.playTrailerAria} <span aria-hidden="true">{isRtl ? "↖" : "↗"}</span>
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="channel-card">
            <div className="channel-card-glow" aria-hidden="true" />
            <div className="channel-header">
              <div className="channel-avatar-wrap">
                <img
                  src="/youtube-avatar.webp"
                  alt="AppsMakerDeluxe Studios YouTube Avatar"
                  className="channel-avatar-img"
                  width="74"
                  height="74"
                />
                <div className="channel-avatar-badge" title="Official Studio Channel">
                  <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor">
                    <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>
                  </svg>
                </div>
              </div>
              <div className="channel-meta">
                <span className="channel-tag">YouTube Creator</span>
                <h3 className="channel-name">{t.youtube.channelTitle}</h3>
                <span className="channel-handle">{t.youtube.channelHandle}</span>
              </div>
            </div>

            <p className="channel-description">{t.youtube.channelDesc}</p>

            <div className="channel-features">
              <div className="channel-feature-item">
                <span className="channel-feature-bullet">🎬</span>
                <span>{t.youtube.feature1}</span>
              </div>
              <div className="channel-feature-item">
                <span className="channel-feature-bullet">⚡</span>
                <span>{t.youtube.feature2}</span>
              </div>
              <div className="channel-feature-item">
                <span className="channel-feature-bullet">📱</span>
                <span>{t.youtube.feature3}</span>
              </div>
            </div>

            <div className="channel-actions grid grid-cols-1 gap-2.5 min-[681px]:grid-cols-2">
              <a
                href={YOUTUBE_CHANNEL_URL}
                target="_blank"
                rel="noreferrer"
                className="button youtube-primary-btn"
                style={{ paddingInline: 9, gap: 7, textAlign: "center" }}
                aria-label={`${t.youtube.subscribeButton}: ${t.youtube.channelTitle}`}
              >
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
                  <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
                </svg>
                <span>{t.youtube.subscribeButton}</span>
                <span aria-hidden="true">{isRtl ? "↖" : "↗"}</span>
              </a>
              <a
                href={INSTAGRAM_PROFILE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="button ghost hover:bg-white/10"
                style={{ paddingInline: 9, gap: 7, textAlign: "center", minHeight: 52 }}
              >
                <InstagramIcon size={20} />
                <span>{INSTAGRAM_FOLLOW_LABEL[language]}</span>
                <span aria-hidden="true">{isRtl ? "↖" : "↗"}</span>
              </a>
              <a
                href={TIKTOK_PROFILE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="button ghost hover:bg-white/10 min-[681px]:col-span-2"
                style={{ paddingInline: 9, gap: 7, textAlign: "center", minHeight: 52 }}
              >
                <TikTokIcon size={20} />
                <span>{TIKTOK_FOLLOW_LABEL[language]}</span>
                <span aria-hidden="true">{isRtl ? "↖" : "↗"}</span>
              </a>
            </div>
          </div>
        </div>
      </section>

      <section className="statement" id="studio" tabIndex={-1}>
        <div className="statement-grid">
          <div className="statement-brand-col">
            <div className="eyebrow">
              <span /> {t.statement.eyebrow}
            </div>
            <div className="statement-badge-wrap">
              <img
                src="/studio-badge.webp"
                alt="AppsMakerDeluxe Studios 3D Badge"
                className="statement-badge-img"
                width="260"
                height="246"
              />
              <div className="statement-badge-glow" aria-hidden="true" />
            </div>
          </div>
          <div className="statement-content-col">
            <blockquote>
              {t.statement.quotePrefix}
              <em>{t.statement.quoteEmphasis}</em>
              {t.statement.quoteSuffix}
            </blockquote>
            <div className="values">
              <div>
                <strong>{t.statement.value1Title}</strong>
                <span>{t.statement.value1Desc}</span>
              </div>
              <div>
                <strong>{t.statement.value2Title}</strong>
                <span>{t.statement.value2Desc}</span>
              </div>
              <div>
                <strong>{t.statement.value3Title}</strong>
                <span>{t.statement.value3Desc}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section contact" id="kontakt" tabIndex={-1}>
        <div className="contact-intro">
          <div className="eyebrow">
            <span /> {t.contact.eyebrow}
          </div>
          <h2>
            {t.contact.titlePrefix}
            <br />
            <em>{t.contact.titleEmphasis}</em>
          </h2>
          <p>{t.contact.lead}</p>
          <a className="mail-link" href={`mailto:${RECIPIENT_EMAIL}`}>
            <span>{RECIPIENT_EMAIL}</span>
            <span aria-hidden="true">{isRtl ? "↖" : "↗"}</span>
          </a>
        </div>
        <ContactForm />
      </section>

      <footer>
        <div className="footer-brand-col">
          <a
            className="brand footer-brand"
            href="#top" onClick={jumpToSection}
            aria-label="AppsMakerDeluxe Studios – Startseite"
          >
            <img
              src="/logo.webp"
              alt="AppsMakerDeluxe Studios Logo"
              className="brand-logo footer-logo"
              width="260"
              height="56"
            />
          </a>
          <p>{t.footer.tagline}</p>
        </div>
        <div className="footer-links flex-wrap">
          <a href="#arbeiten" onClick={jumpToSection}>{t.nav.apps}</a>
          <a href="#videos" onClick={jumpToSection}>{t.nav.videos}</a>
          <a href="#studio" onClick={jumpToSection}>{t.nav.studio}</a>
          <a href="#kontakt" onClick={jumpToSection}>{t.nav.contact}</a>
          <a href="https://appsmakerdeluxe.com/impressum/" style={{ color: "#f2cf8e", fontWeight: 700, textDecoration: "underline", textUnderlineOffset: "4px" }}>Impressum / Legal notice</a>
          <a href={studioPrivacyHref(language)} className="studio-footer-privacy-link">{privacy[0]}</a>
          <a
            href={YOUTUBE_CHANNEL_URL}
            target="_blank"
            rel="noreferrer"
            className="footer-youtube-link"
            aria-label={t.youtube.headerAria}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
              <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
            </svg>
            <span>{t.footer.youtube}</span>
            <span aria-hidden="true">{isRtl ? "↖" : "↗"}</span>
          </a>
          <a
            href={INSTAGRAM_PROFILE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-[7px] font-semibold text-[#f4a8d8] hover:text-[#ffd1ed]"
          >
            <InstagramIcon size={15} />
            <span>Instagram</span>
            <span aria-hidden="true">{isRtl ? "↖" : "↗"}</span>
          </a>
          <a
            href={TIKTOK_PROFILE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-[7px] font-semibold text-[#a2f6ec] hover:text-[#d1fff9]"
          >
            <TikTokIcon size={15} />
            <span>TikTok</span>
            <span aria-hidden="true">{isRtl ? "↖" : "↗"}</span>
          </a>
          <a href="#top" onClick={jumpToSection}>{t.footer.backToTop}</a>
        </div>
        <small>
          © {new Date().getFullYear()} {t.footer.copyright}
        </small>
      </footer>
    </main>
  );
}

export default function Home() {
  return (
    <LanguageProvider>
      <PortfolioView />
    </LanguageProvider>
  );
}
