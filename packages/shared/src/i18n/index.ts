import { en, type I18nDictionary } from "./en.js";
import { am } from "./am.js";
import { om } from "./om.js";

export type Language = "en" | "am" | "om";

export const dictionaries: Record<Language, I18nDictionary> = { en, am, om };

export function getDictionary(lang: Language): I18nDictionary {
  return dictionaries[lang] ?? dictionaries.en;
}

function collectLeafKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectLeafKeys(v as Record<string, unknown>, path));
    } else {
      keys.push(path);
    }
  }
  return keys.sort();
}

export function validateDictionaryParity(): { valid: boolean; missingByLang: Record<Language, string[]> } {
  const baseKeys = collectLeafKeys(en as unknown as Record<string, unknown>);
  const missingByLang: Record<Language, string[]> = { en: [], am: [], om: [] };
  for (const lang of ["en", "am", "om"] as const) {
    const langKeys = new Set(collectLeafKeys(dictionaries[lang] as unknown as Record<string, unknown>));
    missingByLang[lang] = baseKeys.filter((k) => !langKeys.has(k));
  }
  return {
    valid: missingByLang.en.length === 0 && missingByLang.am.length === 0 && missingByLang.om.length === 0,
    missingByLang,
  };
}
