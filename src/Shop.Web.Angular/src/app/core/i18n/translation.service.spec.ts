import { TestBed } from '@angular/core/testing';
import { providePrimeNG } from 'primeng/config';
import { installTestStorage } from '../../testing/test-storage';
import { TranslationService } from './translation.service';
import { translationsEn } from './translations.en';
import { translationsPl } from './translations.pl';

function setup() {
  TestBed.configureTestingModule({
    providers: [providePrimeNG()],
  });
  return TestBed.inject(TranslationService);
}

describe('TranslationService', () => {
  let metaDescription: HTMLMetaElement;

  beforeEach(() => {
    installTestStorage();
    window.localStorage.clear();
    document.documentElement.lang = 'pl';
    document.title = '';
    document.querySelector('meta[name="description"]')?.remove();
    metaDescription = document.createElement('meta');
    metaDescription.name = 'description';
    document.head.appendChild(metaDescription);
  });

  afterEach(() => {
    metaDescription.remove();
  });

  it('defaults to Polish, updates the document and persists the language', () => {
    const i18n = setup();

    expect(i18n.language()).toBe('pl');
    expect(i18n.t('nav.products')).toBe('Produkty');
    expect(document.documentElement.lang).toBe('pl');
    expect(document.title).toBe('Shop — panel sklepu');
    expect(metaDescription.content).toBe('Shop — panel sklepu');
    expect(window.localStorage.getItem('shop.lang')).toBe('pl');
  });

  it('switches to English and interpolates parameters', () => {
    const i18n = setup();

    i18n.setLanguage('en');

    expect(i18n.language()).toBe('en');
    expect(i18n.t('nav.products')).toBe('Products');
    expect(i18n.t('error.tooManyRequests', { seconds: 30 })).toContain('30');
    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe('Shop — store console');
    expect(metaDescription.content).toBe('Shop — store console');
    expect(window.localStorage.getItem('shop.lang')).toBe('en');
  });

  it('restores the saved language on startup', () => {
    window.localStorage.setItem('shop.lang', 'en');
    const i18n = setup();

    expect(i18n.language()).toBe('en');
    expect(i18n.t('auth.login')).toBe('Sign in');
  });

  it('keeps Polish and English dictionaries complete and aligned', () => {
    expect(Object.keys(translationsEn).sort()).toEqual(Object.keys(translationsPl).sort());
  });
});
