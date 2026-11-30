export const seasonalThemes = [
  "winter", "spring", "summer", "autumn", "christmas", "new-year", "easter", "halloween",
] as const;

export type SeasonalTheme = (typeof seasonalThemes)[number];

const berlinDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

function easterSunday(year: number) {
  // Gregorian computus (Meeus/Jones/Butcher).
  const goldenYear = year % 19;
  const century = Math.floor(year / 100);
  const remainder = year % 100;
  const leapCenturies = Math.floor(century / 4);
  const solarCorrection = Math.floor((century + 8) / 25);
  const lunarCorrection = Math.floor((century - solarCorrection + 1) / 3);
  const epact = (19 * goldenYear + century - leapCenturies - lunarCorrection + 15) % 30;
  const weekday = (32 + 2 * (century % 4) + 2 * Math.floor(remainder / 4) - epact - remainder % 4) % 7;
  const correction = Math.floor((goldenYear + 11 * epact + 22 * weekday) / 451);
  const date = epact + weekday - 7 * correction + 114;
  return Date.UTC(year, Math.floor(date / 31) - 1, date % 31 + 1);
}

export function getSeasonalTheme(now: Date): SeasonalTheme {
  const parts = berlinDate.formatToParts(now);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const day = Number(parts.find((part) => part.type === "day")?.value);

  if ((month === 12 && day <= 28) || (year === 2026 && month === 11 && day === 30)) return "christmas";
  if ((month === 12 && day === 31) || (month === 1 && day <= 3)) return "new-year";
  if (month === 10 && day >= 25) return "halloween";

  // Use UTC for arithmetic on Berlin calendar dates, so DST never changes the result.
  const daysFromEaster = (Date.UTC(year, month - 1, day) - easterSunday(year)) / 86_400_000;
  if (daysFromEaster >= -2 && daysFromEaster <= 1) return "easter";
  if (month >= 3 && month <= 5) return "spring";
  if (month >= 6 && month <= 8) return "summer";
  if (month >= 9 && month <= 11) return "autumn";
  return "winter";
}
