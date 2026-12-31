import { HttpContext, HttpContextToken } from '@angular/common/http';

export const SKIP_ERROR_HANDLING = new HttpContextToken<boolean>(() => false);

export function skipErrorHandlingContext(): HttpContext {
  return new HttpContext().set(SKIP_ERROR_HANDLING, true);
}
