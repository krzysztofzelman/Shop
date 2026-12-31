import { Injectable, computed, signal } from '@angular/core';
import { APP_CONFIG } from '../config/app-config';

export type ThemeMode = 'light' | 'dark';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly currentTheme = signal<ThemeMode>(this.readInitialTheme());

  readonly theme = this.currentTheme.asReadonly();
  readonly isDark = computed(() => this.currentTheme() === 'dark');

  constructor() {
    this.applyTheme(this.currentTheme());
  }

  setTheme(theme: ThemeMode): void {
    if (theme === this.currentTheme()) {
      return;
    }

    this.currentTheme.set(theme);
    this.applyTheme(theme);
  }

  toggle(): void {
    this.setTheme(this.currentTheme() === 'dark' ? 'light' : 'dark');
  }

  private applyTheme(theme: ThemeMode): void {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('app-dark', theme === 'dark');
    }

    try {
      window.localStorage.setItem(APP_CONFIG.storageKeys.theme, theme);
    } catch {
      // Storage can be unavailable in privacy mode; the theme still works for the session.
    }
  }

  private readInitialTheme(): ThemeMode {
    try {
      const saved = window.localStorage.getItem(APP_CONFIG.storageKeys.theme);
      if (saved === 'light' || saved === 'dark') {
        return saved;
      }
    } catch {
      // Ignore unavailable storage.
    }

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }

    return 'light';
  }
}
