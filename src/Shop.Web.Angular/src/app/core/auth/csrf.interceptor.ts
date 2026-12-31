import type { HttpInterceptorFn } from '@angular/common/http';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const csrfInterceptor: HttpInterceptorFn = (request, next) => {
  if (STATE_CHANGING_METHODS.has(request.method.toUpperCase()) && !request.headers.has('X-Requested-With')) {
    return next(request.clone({ setHeaders: { 'X-Requested-With': 'XMLHttpRequest' } }));
  }

  return next(request);
};
