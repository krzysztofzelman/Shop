import { TestBed } from '@angular/core/testing';
import { installTestStorage } from '../../testing/test-storage';
import { ThemeService } from './theme.service';

function setup() {
  TestBed.configureTestingModule({});
  return TestBed.inject(ThemeService);
}

describe('ThemeService', () => {
  beforeEach(() => {
    installTestStorage();
    window.localStorage.clear();
    document.documentElement.classList.remove('app-dark');
  });

  it('applies the light theme by default', () => {
    window.localStorage.setItem('shop.theme', 'light');
    const theme = setup();

    expect(theme.theme()).toBe('light');
    expect(theme.isDark()).toBe(false);
    expect(document.documentElement.classList.contains('app-dark')).toBe(false);
  });

  it('toggles dark mode and persists the choice', () => {
    window.localStorage.setItem('shop.theme', 'light');
    const theme = setup();

    theme.toggle();

    expect(theme.theme()).toBe('dark');
    expect(theme.isDark()).toBe(true);
    expect(document.documentElement.classList.contains('app-dark')).toBe(true);
    expect(window.localStorage.getItem('shop.theme')).toBe('dark');

    theme.toggle();

    expect(theme.theme()).toBe('light');
    expect(document.documentElement.classList.contains('app-dark')).toBe(false);
    expect(window.localStorage.getItem('shop.theme')).toBe('light');
  });

  it('restores a saved dark theme on startup', () => {
    window.localStorage.setItem('shop.theme', 'dark');
    const theme = setup();

    expect(theme.isDark()).toBe(true);
    expect(document.documentElement.classList.contains('app-dark')).toBe(true);
  });
});
