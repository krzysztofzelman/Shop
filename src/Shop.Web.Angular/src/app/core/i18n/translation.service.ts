import { Injectable, computed, inject, signal } from '@angular/core';
import { PrimeNG } from 'primeng/config';
import { APP_CONFIG } from '../config/app-config';
import { getPrimeNgTranslation } from './prime-translations';
import type {
  Language,
  TranslationDictionary,
  TranslationKey,
  TranslationParams,
} from './translation.model';
import { translationsEn } from './translations.en';
import { translationsPl } from './translations.pl';

@Injectable({ providedIn: 'root' })
export class TranslationService {
  private readonly primeNg = inject(PrimeNG);

  private readonly currentLanguage = signal<Language>(this.readInitialLanguage());

  readonly language = this.currentLanguage.asReadonly();
  readonly dictionary = computed<TranslationDictionary>(() =>
    this.currentLanguage() === 'en' ? translationsEn : translationsPl,
  );

  constructor() {
    this.applyLanguage(this.currentLanguage());
  }

  t(key: TranslationKey, params?: TranslationParams): string {
    const template = this.dictionary()[key];
    if (!params) {
      return template;
    }

    return template.replace(/\{(\w+)\}/g, (match, name: string) =>
      params[name] === undefined ? match : String(params[name]),
    );
  }

  setLanguage(language: Language): void {
    if (language === this.currentLanguage()) {
      return;
    }

    this.currentLanguage.set(language);
    this.applyLanguage(language);
  }

  private applyLanguage(language: Language): void {
    const dictionary = language === 'en' ? translationsEn : translationsPl;
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
      document.title = dictionary['document.title'];
      document
        .querySelector('meta[name="description"]')
        ?.setAttribute('content', dictionary['document.description']);
    }

    try {
      window.localStorage.setItem(APP_CONFIG.storageKeys.language, language);
    } catch {
      // Storage can be unavailable in privacy mode; the language still works for the session.
    }

    this.primeNg.setTranslation(getPrimeNgTranslation(language));
  }

  private readInitialLanguage(): Language {
    try {
      const saved = window.localStorage.getItem(APP_CONFIG.storageKeys.language);
      if (saved === 'pl' || saved === 'en') {
        return saved;
      }
    } catch {
      // Ignore unavailable storage.
    }

    return 'pl';
  }
}
