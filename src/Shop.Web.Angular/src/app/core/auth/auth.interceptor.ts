import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { MessageService } from 'primeng/api';
import { APP_CONFIG } from '../config/app-config';
import { ApiErrorService } from '../http/api-error.service';
import { SKIP_ERROR_HANDLING } from '../http/http-context.tokens';
import { withErrorHandler } from '../http/observable-helpers';
import { TranslationService } from '../i18n/translation.service';
import { AuthService } from './auth.service';

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(AuthService);
  const apiError = inject(ApiErrorService);
  const messages = inject(MessageService);
  const i18n = inject(TranslationService);
  const skipHandling = request.context.get(SKIP_ERROR_HANDLING);

  return withErrorHandler(next(request), (error: unknown) => {
    if (!(error instanceof HttpErrorResponse) || skipHandling) {
      return;
    }

    if (error.status === 401) {
      auth.handleUnauthorized();
    } else if (error.status === 403 || error.status === 429) {
      const info = apiError.fromHttpError(error);
      messages.add({
        severity: error.status === 429 ? 'warn' : 'error',
        summary: i18n.t('error.genericTitle'),
        detail: info.message,
        life: APP_CONFIG.toastLifeMs,
      });
    }
  });
};
