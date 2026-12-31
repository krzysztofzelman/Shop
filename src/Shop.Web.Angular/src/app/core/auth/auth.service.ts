import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { MessageService } from 'primeng/api';
import { APP_CONFIG } from '../config/app-config';
import { skipErrorHandlingContext } from '../http/http-context.tokens';
import { firstValue } from '../http/observable-helpers';
import { TranslationService } from '../i18n/translation.service';
import type { Credentials, SessionResponse, SessionStatus } from './session.model';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly messages = inject(MessageService);
  private readonly i18n = inject(TranslationService);

  private readonly sessionStatus = signal<SessionStatus>('unknown');
  private readonly sessionLogin = signal<string | null>(null);
  private readonly sessionExpiresAt = signal<string | null>(null);

  private expiryTimer: ReturnType<typeof setTimeout> | null = null;
  private restorePromise: Promise<void> | null = null;
  private handlingUnauthorized = false;

  readonly status = this.sessionStatus.asReadonly();
  readonly loginName = this.sessionLogin.asReadonly();
  readonly expiresAt = this.sessionExpiresAt.asReadonly();
  readonly isAuthenticated = computed(() => this.sessionStatus() === 'authenticated');

  restore(): Promise<void> {
    if (!this.restorePromise) {
      this.restorePromise = this.loadSession().finally(() => {
        this.restorePromise = null;
      });
    }

    return this.restorePromise;
  }

  async login(credentials: Credentials): Promise<void> {
    await firstValue(
      this.http.post<void>(APP_CONFIG.endpoints.session, credentials, {
        context: skipErrorHandlingContext(),
      }),
    );

    const session = await firstValue(
      this.http.get<SessionResponse>(APP_CONFIG.endpoints.session, {
        context: skipErrorHandlingContext(),
      }),
    );

    this.applySession(session);
    this.messages.add({
      severity: 'success',
      summary: this.i18n.t('app.name'),
      detail: this.i18n.t('auth.loggedIn'),
      life: APP_CONFIG.toastLifeMs,
    });
  }

  async logout(): Promise<void> {
    try {
      await firstValue(
        this.http.delete<void>(APP_CONFIG.endpoints.session, {
          context: skipErrorHandlingContext(),
        }),
      );
    } catch {
      // The local state is cleared even if the server call fails; the cookie expires on its own.
    } finally {
      this.clearSession();
      this.messages.add({
        severity: 'info',
        summary: this.i18n.t('app.name'),
        detail: this.i18n.t('auth.loggedOut'),
        life: APP_CONFIG.toastLifeMs,
      });
      await this.router.navigate(['/login']);
    }
  }

  handleUnauthorized(): void {
    if (this.handlingUnauthorized) {
      return;
    }

    this.handlingUnauthorized = true;
    const wasAuthenticated = this.sessionStatus() === 'authenticated';
    this.clearSession();

    if (wasAuthenticated) {
      this.messages.add({
        severity: 'warn',
        summary: this.i18n.t('error.genericTitle'),
        detail: this.i18n.t('auth.sessionExpired'),
        life: APP_CONFIG.toastLifeMs,
      });
    }

    const currentUrl = this.router.url;
    if (currentUrl.startsWith('/login')) {
      this.handlingUnauthorized = false;
      return;
    }

    void Promise.resolve(
      this.router.navigate(['/login'], { queryParams: { returnUrl: currentUrl } }),
    ).finally(() => {
      this.handlingUnauthorized = false;
    });
  }

  private async loadSession(): Promise<void> {
    try {
      const session = await firstValue(
        this.http.get<SessionResponse>(APP_CONFIG.endpoints.session, {
          context: skipErrorHandlingContext(),
        }),
      );
      this.applySession(session);
    } catch (error) {
      this.clearSession();
      if (!(error instanceof HttpErrorResponse)) {
        throw error;
      }
    }
  }

  private applySession(session: SessionResponse): void {
    this.sessionStatus.set('authenticated');
    this.sessionLogin.set(session.login);
    this.sessionExpiresAt.set(session.expiresAt);
    this.handlingUnauthorized = false;
    this.scheduleExpiry(session.expiresAt);
  }

  private clearSession(): void {
    this.clearExpiryTimer();
    this.sessionStatus.set('anonymous');
    this.sessionLogin.set(null);
    this.sessionExpiresAt.set(null);
  }

  private scheduleExpiry(expiresAt: string): void {
    this.clearExpiryTimer();
    const expiresAtMs = Date.parse(expiresAt);
    if (Number.isNaN(expiresAtMs)) {
      return;
    }

    const delay = expiresAtMs - Date.now() - APP_CONFIG.sessionExpiryLeadMs;
    if (delay <= 0) {
      return;
    }

    this.expiryTimer = setTimeout(() => {
      this.expireSession();
    }, delay);
  }

  private expireSession(): void {
    this.clearExpiryTimer();
    this.clearSession();
    this.messages.add({
      severity: 'warn',
      summary: this.i18n.t('error.genericTitle'),
      detail: this.i18n.t('auth.sessionExpired'),
      life: APP_CONFIG.toastLifeMs,
    });

    const currentUrl = this.router.url;
    if (!currentUrl.startsWith('/login')) {
      void this.router.navigate(['/login'], { queryParams: { returnUrl: currentUrl } });
    }
  }

  private clearExpiryTimer(): void {
    if (this.expiryTimer !== null) {
      clearTimeout(this.expiryTimer);
      this.expiryTimer = null;
    }
  }
}
