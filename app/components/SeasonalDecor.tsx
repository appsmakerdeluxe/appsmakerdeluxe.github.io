"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { useLanguage } from "../i18n/LanguageContext";
import { getSeasonalTheme, seasonalThemes, type SeasonalTheme } from "./season-calendar";

const snowLabel = {
  de: "Schneefall", en: "Snowfall", fr: "Chute de neige", es: "Nieve",
  ar: "تساقط الثلج", fa: "بارش برف", ja: "雪の演出", zh: "飘雪效果",
  it: "Nevicata", pt: "Neve", ru: "Снегопад", tr: "Kar yağışı",
};

const effectLabel = {
  de: "Animationen", en: "Animations", fr: "Animations", es: "Animaciones",
  ar: "الحركات البصرية", fa: "پویانمایی‌ها", ja: "アニメーション", zh: "动画效果",
  it: "Animazioni", pt: "Animações", ru: "Анимация", tr: "Animasyonlar",
};

export default function SeasonalDecor() {
  const { language } = useLanguage();
  const [theme, setTheme] = useState<SeasonalTheme | "standard">("standard");
  const [motion, setMotion] = useState(true);

  useEffect(() => {
    const update = () => {
      const preview = new URLSearchParams(window.location.search).get("theme");
      const selected = seasonalThemes.find((name) => name === preview);
      const next = preview === "standard" ? "standard" : selected ?? getSeasonalTheme(new Date());
      if (next === "standard") document.documentElement.removeAttribute("data-season");
      else document.documentElement.dataset.season = next;
      setTheme(next);
    };
    update();
    const timer = window.setInterval(update, 30_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      document.documentElement.removeAttribute("data-season");
    };
  }, []);

  if (theme === "standard") return null;
  const hasSnow = theme === "christmas" || theme === "winter";

  return (
    <>
      <div className="season-trim" aria-hidden="true" />
      {motion && (
        <div key={theme} className="season-particles" aria-hidden="true">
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
      <button className="season-toggle" type="button" aria-pressed={motion} onClick={() => setMotion((on) => !on)}>
        <span aria-hidden="true">{hasSnow ? "❄" : "✦"}</span> {(hasSnow ? snowLabel : effectLabel)[language]}
      </button>
    </>
  );
}
