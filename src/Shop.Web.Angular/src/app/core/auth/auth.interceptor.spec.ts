import {
  HttpErrorResponse,
  HttpClient,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import { providePrimeNG } from 'primeng/config';
import { vi } from 'vitest';
import { installTestStorage } from '../../testing/test-storage';
import { skipErrorHandlingContext } from '../http/http-context.tokens';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';
import { csrfInterceptor } from './csrf.interceptor';

function setup() {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(withInterceptors([csrfInterceptor, authInterceptor])),
      provideHttpClientTesting(),
      providePrimeNG(),
      MessageService,
    ],
  });

  return {
    http: TestBed.inject(HttpClient),
    controller: TestBed.inject(HttpTestingController),
    auth: TestBed.inject(AuthService),
    messages: TestBed.inject(MessageService),
  };
}

describe('authInterceptor', () => {
  beforeEach(() => {
    installTestStorage();
    window.localStorage.clear();
  });

  it('delegates 401 on protected requests to AuthService', () => {
    const { http, controller, auth } = setup();
    const handleUnauthorized = vi.spyOn(auth, 'handleUnauthorized').mockImplementation(() => {});
    let caught: unknown;

    http.get('/api/Product').subscribe({ error: (error: unknown) => (caught = error) });
    controller.expectOne('/api/Product').flush('Unauthorized', {
      status: 401,
      statusText: 'Unauthorized',
    });

    expect(handleUnauthorized).toHaveBeenCalledTimes(1);
    expect(caught).toBeInstanceOf(HttpErrorResponse);
    expect((caught as HttpErrorResponse).status).toBe(401);
  });

  it('does not delegate 401 for silent requests', () => {
    const { http, controller, auth } = setup();
    const handleUnauthorized = vi.spyOn(auth, 'handleUnauthorized').mockImplementation(() => {});
    let caught: unknown;

    http.get('/api/Session', { context: skipErrorHandlingContext() }).subscribe({
      error: (error: unknown) => (caught = error),
    });
    controller.expectOne('/api/Session').flush('Unauthorized', {
      status: 401,
      statusText: 'Unauthorized',
    });

    expect(handleUnauthorized).not.toHaveBeenCalled();
    expect((caught as HttpErrorResponse).status).toBe(401);
  });

  it('shows a translated message for 403 responses', () => {
    const { http, controller, messages } = setup();
    const addMessage = vi.spyOn(messages, 'add');
    let caught: unknown;

    http.post('/api/Product', {}).subscribe({ error: (error: unknown) => (caught = error) });
    controller.expectOne('/api/Product').flush('Forbidden: CSRF check failed', {
      status: 403,
      statusText: 'Forbidden',
    });

    expect(addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        severity: 'error',
        detail: expect.stringContaining('odrzucone'),
      }),
    );
    expect((caught as HttpErrorResponse).status).toBe(403);
  });

  it('shows a warning with retry-after seconds for 429 responses', () => {
    const { http, controller, messages } = setup();
    const addMessage = vi.spyOn(messages, 'add');
    let caught: unknown;

    http.post('/api/Session', {}).subscribe({ error: (error: unknown) => (caught = error) });
    controller.expectOne('/api/Session').flush('Too many failed login attempts.', {
      status: 429,
      statusText: 'Too Many Requests',
      headers: { 'Retry-After': '45' },
    });

    expect(addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        severity: 'warn',
        detail: expect.stringContaining('45'),
      }),
    );
    expect((caught as HttpErrorResponse).status).toBe(429);
  });
});
