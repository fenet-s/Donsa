import type { Language } from "../i18n/index.js";

export type CalendarPreference = "ethiopian" | "gregorian";

const JD_OFFSET_AMETE_MIHRET = 1723856;
const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;

const ETHIOPIC_MONTHS: Record<Language, readonly string[]> = {
  en: [
    "Meskerem", "Tikimt", "Hidar", "Tahsas", "Tir", "Yekatit",
    "Megabit", "Miyazya", "Ginbot", "Sene", "Hamle", "Nehase", "Pagume",
  ],
  am: [
    "መስከረም", "ጥቅምት", "ኅዳር", "ታኅሣሥ", "ጥር", "የካቲት",
    "መጋቢት", "ሚያዝያ", "ግንቦት", "ሰኔ", "ሐምሌ", "ነሐሴ", "ጳጉሜ",
  ],
  om: [
    "Fulbaana", "Onkololeessa", "Sadaasa", "Muddee", "Amajjii", "Guraandhala",
    "Bitootessa", "Elba", "Caamsaa", "Waxabajjii", "Adoolessa", "Hagayya", "Qaammee",
  ],
};

const GREGORIAN_MONTHS: Record<Language, readonly string[]> = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  am: ["ጃንዩ", "ፌብሩ", "ማርች", "ኤፕሪ", "ሜይ", "ጁን", "ጁላይ", "ኦገስ", "ሴፕቴ", "ኦክቶ", "ኖቬም", "ዲሴም"],
  om: ["Amaj", "Gura", "Bito", "Elba", "Caam", "Waxa", "Adool", "Hagay", "Fulb", "Onko", "Sada", "Mudd"],
};

const PERIOD_LABELS: Record<Language, { morning: string; afternoon: string; evening: string; night: string }> = {
  en: { morning: "Morning", afternoon: "Afternoon", evening: "Evening", night: "Night" },
  am: { morning: "ጠዋት", afternoon: "ከሰዓት", evening: "ምሽት", night: "ሌሊት" },
  om: { morning: "Ganama", afternoon: "Waaree booda", evening: "Galgala", night: "Halkan" },
};

export interface EatDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

export function toEatDateParts(utcDate: Date | string): EatDateParts {
  const d = typeof utcDate === "string" ? new Date(utcDate) : utcDate;
  const eat = new Date(d.getTime() + EAT_OFFSET_MS);
  return {
    year: eat.getUTCFullYear(),
    month: eat.getUTCMonth() + 1,
    day: eat.getUTCDate(),
    hour: eat.getUTCHours(),
    minute: eat.getUTCMinutes(),
  };
}

export function gregorianToEthiopian(year: number, month: number, day: number): { year: number; month: number; day: number } {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  const jdn =
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045;

  const r = (jdn - JD_OFFSET_AMETE_MIHRET) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  const ethYear =
    4 * Math.floor((jdn - JD_OFFSET_AMETE_MIHRET) / 1461) +
    Math.floor(r / 365) -
    Math.floor(r / 1460);
  const ethMonth = Math.floor(n / 30) + 1;
  const ethDay = (n % 30) + 1;

  return { year: ethYear, month: ethMonth, day: ethDay };
}

export function formatEatDateTime(
  utcDate: Date | string,
  lang: Language = "en",
  calendar: CalendarPreference = "gregorian"
): string {
  const parts = toEatDateParts(utcDate);
  const pad = (v: number) => String(v).padStart(2, "0");

  let dateStr: string;
  if (calendar === "ethiopian") {
    const eth = gregorianToEthiopian(parts.year, parts.month, parts.day);
    const monthName = ETHIOPIC_MONTHS[lang][eth.month - 1] ?? `M${eth.month}`;
    dateStr = `${monthName} ${eth.day}, ${eth.year}`;
  } else {
    const monthName = GREGORIAN_MONTHS[lang][parts.month - 1] ?? `M${parts.month}`;
    dateStr = `${monthName} ${parts.day}, ${parts.year}`;
  }

  const periods = PERIOD_LABELS[lang];
  let period = periods.night;
  if (parts.hour >= 6 && parts.hour < 12) period = periods.morning;
  else if (parts.hour >= 12 && parts.hour < 18) period = periods.afternoon;
  else if (parts.hour >= 18 && parts.hour < 22) period = periods.evening;

  if (calendar === "ethiopian") {
    // Ethiopian clock starts at 06:00 (sunrise = 12:00 / 0:00, 07:00 = 1:00)
    const shifted = (parts.hour + 18) % 12;
    const ethHour = shifted === 0 ? 12 : shifted;
    return `${dateStr} · ${ethHour}:${pad(parts.minute)} (${period})`;
  }

  const hour12 = parts.hour % 12 === 0 ? 12 : parts.hour % 12;
  const ampm = parts.hour < 12 ? "AM" : "PM";
  return `${dateStr} · ${hour12}:${pad(parts.minute)} ${ampm}`;
}
