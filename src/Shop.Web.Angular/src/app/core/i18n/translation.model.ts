import type { translationsPl } from './translations.pl';

export type Language = 'pl' | 'en';
export type TranslationKey = keyof typeof translationsPl;
export type TranslationParams = Record<string, string | number>;
export type TranslationDictionary = Record<TranslationKey, string>;
