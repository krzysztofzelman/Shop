import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { MenuItem } from 'primeng/api';
import { Button } from 'primeng/button';
import { Menu } from 'primeng/menu';
import { AuthService } from '../../core/auth/auth.service';
import { TranslationService } from '../../core/i18n/translation.service';
import type { Language } from '../../core/i18n/translation.model';
import { ThemeService } from '../../core/theme/theme.service';

@Component({
  selector: 'app-topbar',
  imports: [Button, Menu],
  templateUrl: './topbar.html',
  styleUrl: './topbar.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Topbar {
  protected readonly i18n = inject(TranslationService);
  protected readonly theme = inject(ThemeService);
  protected readonly auth = inject(AuthService);

  private readonly router = inject(Router);
  private readonly currentUrl = signal(this.router.url);

  readonly menuClick = output<void>();

  constructor() {
    const destroyRef = inject(DestroyRef);
    const subscription = this.router.events.subscribe((event) => {
      if (event instanceof NavigationEnd) {
        this.currentUrl.set(event.urlAfterRedirects);
      }
    });
    destroyRef.onDestroy(() => subscription.unsubscribe());
  }

  protected readonly pageTitle = computed(() => {
    const url = this.currentUrl().split('?')[0].split('#')[0];
    if (url.startsWith('/products')) {
      return this.i18n.t('nav.products');
    }
    if (url.startsWith('/orders')) {
      return this.i18n.t('nav.orders');
    }
    if (url.startsWith('/login')) {
      return this.i18n.t('auth.loginTitle');
    }
    if (url === '/' || url === '') {
      return this.i18n.t('nav.home');
    }
    return this.i18n.t('app.tagline');
  });

  protected readonly userMenuItems = computed<MenuItem[]>(() => [
    {
      label: this.i18n.t('auth.logout'),
      icon: 'pi pi-sign-out',
      command: () => {
        void this.auth.logout();
      },
    },
  ]);

  protected openMenu(): void {
    this.menuClick.emit();
  }

  protected setLanguage(language: Language): void {
    this.i18n.setLanguage(language);
  }

  protected openLogin(): void {
    void this.router.navigate(['/login']);
  }
}
