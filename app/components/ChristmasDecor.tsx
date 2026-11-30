"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { useLanguage } from "../i18n/LanguageContext";

const berlinDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

const snowLabel = {
  de: "Schneefall", en: "Snowfall", fr: "Chute de neige", es: "Nieve",
  ar: "تساقط الثلج", fa: "بارش برف", ja: "雪の演出", zh: "飘雪效果",
  it: "Nevicata", pt: "Neve", ru: "Снегопад", tr: "Kar yağışı",
};

export function isChristmasSeason(now: Date) {
  const date = berlinDate.formatToParts(now);
  const month = Number(date.find((part) => part.type === "month")?.value);
  const day = Number(date.find((part) => part.type === "day")?.value);
  const year = Number(date.find((part) => part.type === "year")?.value);
  if (year === 2026 && month === 11 && day === 30) return true;
  return month === 12 && day >= 1 && day <= 28;
}

export default function ChristmasDecor() {
  const { language } = useLanguage();
  const [active, setActive] = useState(false);
  const [snow, setSnow] = useState(true);

  useEffect(() => {
    const preview = new URLSearchParams(window.location.search).get("theme");
    const update = () => {
      const showChristmas = preview === "christmas" ||
        (preview !== "standard" && isChristmasSeason(new Date()));
      document.documentElement.toggleAttribute("data-christmas", showChristmas);
      setActive(showChristmas);
    };
    update();
    const timer = window.setInterval(update, 30_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      document.documentElement.removeAttribute("data-christmas");
    };
  }, []);

  if (!active) return null;

  return (
    <>
      <div className="christmas-lights" aria-hidden="true" />
      {snow && (
        <div className="christmas-snow" aria-hidden="true">
          {Array.from({ length: 36 }, (_, index) => (
            <i
              key={index}
              style={{
                "--flake-x": `${(index * 37 + 3) % 100}%`,
                "--flake-size": `${2 + (index * 7) % 5}px`,
                "--flake-time": `${12 + (index * 11) % 17}s`,
                "--flake-delay": `-${(index * 13) % 27}s`,
                "--flake-drift": `${index % 2 ? 85 : -55}px`,
              } as CSSProperties}
            />
          ))}
        </div>
      )}
      <button className="christmas-snow-toggle" type="button" aria-pressed={snow} onClick={() => setSnow(!snow)}>
        <span aria-hidden="true">❄</span> {snowLabel[language]}
      </button>
    </>
  );
}
