import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { TranslationService } from '../i18n/translation.service';
import type { ApiErrorInfo } from './api-error.model';

@Injectable({ providedIn: 'root' })
export class ApiErrorService {
  private readonly i18n = inject(TranslationService);

  fromHttpError(error: HttpErrorResponse): ApiErrorInfo {
    const retryAfterSeconds = this.parseRetryAfter(error);

    if (error.status === 0) {
      return { status: 0, message: this.i18n.t('error.network'), retryAfterSeconds: null };
    }

    if (error.status === 400) {
      return {
        status: 400,
        message: this.extractText(error.error) ?? this.i18n.t('error.badRequest'),
        retryAfterSeconds: null,
      };
    }

    if (error.status === 401) {
      return { status: 401, message: this.i18n.t('error.unauthorized'), retryAfterSeconds: null };
    }

    if (error.status === 403) {
      return { status: 403, message: this.i18n.t('error.forbidden'), retryAfterSeconds: null };
    }

    if (error.status === 404) {
      return { status: 404, message: this.i18n.t('error.notFound'), retryAfterSeconds: null };
    }

    if (error.status === 429) {
      return {
        status: 429,
        message:
          retryAfterSeconds === null
            ? this.i18n.t('error.tooManyRequestsGeneric')
            : this.i18n.t('error.tooManyRequests', { seconds: retryAfterSeconds }),
        retryAfterSeconds,
      };
    }

    if (error.status >= 500) {
      return { status: error.status, message: this.i18n.t('error.server'), retryAfterSeconds: null };
    }

    return {
      status: error.status,
      message: this.i18n.t('error.unexpected', { status: error.status }),
      retryAfterSeconds: null,
    };
  }

  private parseRetryAfter(error: HttpErrorResponse): number | null {
    const header = error.headers?.get('Retry-After');
    if (!header) {
      return null;
    }

    const seconds = Number.parseInt(header, 10);
    return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
  }

  private extractText(body: unknown): string | null {
    if (typeof body !== 'string') {
      return null;
    }

    const text = body.trim();
    return text.length > 0 ? text : null;
  }
}
