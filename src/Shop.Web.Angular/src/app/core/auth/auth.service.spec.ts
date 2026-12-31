import { HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import { providePrimeNG } from 'primeng/config';
import { vi } from 'vitest';
import { installTestStorage } from '../../testing/test-storage';
import { AuthService } from './auth.service';
import { csrfInterceptor } from './csrf.interceptor';

const SESSION_URL = '/api/Session';
const PAST_EXPIRY = '2026-01-01T00:00:00.000Z';

function setup() {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(withInterceptors([csrfInterceptor])),
      provideHttpClientTesting(),
      providePrimeNG(),
      MessageService,
    ],
  });

  return {
    auth: TestBed.inject(AuthService),
    http: TestBed.inject(HttpTestingController),
    router: TestBed.inject(Router),
    messages: TestBed.inject(MessageService),
  };
}

describe('AuthService', () => {
  beforeEach(() => {
    installTestStorage();
    window.localStorage.clear();
    window.sessionStorage.clear();
    document.cookie = 'shop_session=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('restores an authenticated session from GET /api/Session', async () => {
    const { auth, http } = setup();

    const restore = auth.restore();
    const request = http.expectOne(SESSION_URL);
    expect(request.request.method).toBe('GET');
    expect(request.request.headers.has('X-Requested-With')).toBe(false);
    expect(request.request.headers.has('X-Token')).toBe(false);
    request.flush({ login: 'admin', expiresAt: PAST_EXPIRY });

    await restore;
    expect(auth.status()).toBe('authenticated');
    expect(auth.isAuthenticated()).toBe(true);
    expect(auth.loginName()).toBe('admin');
    expect(auth.expiresAt()).toBe(PAST_EXPIRY);
    expect(window.sessionStorage.length).toBe(0);
    expect(document.cookie).not.toContain('shop_session');
    http.verify();
  });

  it('treats a 401 session probe as anonymous', async () => {
    const { auth, http } = setup();

    const restore = auth.restore();
    http.expectOne(SESSION_URL).flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });
    await restore;

    expect(auth.status()).toBe('anonymous');
    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.loginName()).toBeNull();
  });

  it('logs in with POST /api/Session, CSRF header and no token in body or storage', async () => {
    const { auth, http } = setup();

    const login = auth.login({ login: 'admin', password: 'secret123' });
    const post = http.expectOne(SESSION_URL);
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({ login: 'admin', password: 'secret123' });
    expect(post.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
    expect(post.request.headers.has('X-Token')).toBe(false);
    post.flush(null, { status: 204, statusText: 'No Content' });
    await Promise.resolve();
    await Promise.resolve();

    const probe = http.expectOne(SESSION_URL);
    expect(probe.request.method).toBe('GET');
    probe.flush({ login: 'admin', expiresAt: PAST_EXPIRY });
    await login;

    expect(auth.status()).toBe('authenticated');
    expect(auth.loginName()).toBe('admin');
    expect(window.sessionStorage.length).toBe(0);
    expect(window.localStorage.getItem('shop.lang')).toBe('pl');
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      expect(key?.startsWith('shop.')).toBe(true);
      expect(window.localStorage.getItem(key ?? '')).not.toContain('secret123');
    }
    expect(document.cookie).not.toContain('shop_session');
    http.verify();
  });

  it('propagates a failed login and keeps the session unauthenticated', async () => {
    const { auth, http } = setup();

    const login = auth.login({ login: 'admin', password: 'wrong' });
    http.expectOne(SESSION_URL).flush(null, { status: 401, statusText: 'Unauthorized' });

    await expect(login).rejects.toBeInstanceOf(HttpErrorResponse);
    expect(auth.isAuthenticated()).toBe(false);
  });

  it('logs out with DELETE /api/Session, clears state and navigates to login', async () => {
    const { auth, http, router } = setup();
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const restore = auth.restore();
    http.expectOne(SESSION_URL).flush({ login: 'admin', expiresAt: PAST_EXPIRY });
    await restore;

    const logout = auth.logout();
    const request = http.expectOne(SESSION_URL);
    expect(request.request.method).toBe('DELETE');
    expect(request.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
    request.flush(null, { status: 204, statusText: 'No Content' });
    await logout;

    expect(auth.status()).toBe('anonymous');
    expect(auth.loginName()).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/login']);
  });

  it('clears local state even when the logout request fails', async () => {
    const { auth, http, router } = setup();
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const restore = auth.restore();
    http.expectOne(SESSION_URL).flush({ login: 'admin', expiresAt: PAST_EXPIRY });
    await restore;

    const logout = auth.logout();
    http.expectOne(SESSION_URL).flush('Server error', { status: 500, statusText: 'Server Error' });
    await logout;

    expect(auth.status()).toBe('anonymous');
    expect(navigate).toHaveBeenCalledWith(['/login']);
  });

  it('handles an unauthorized response by clearing the session and redirecting to login', async () => {
    const { auth, http, router, messages } = setup();
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const addMessage = vi.spyOn(messages, 'add');

    const restore = auth.restore();
    http.expectOne(SESSION_URL).flush({ login: 'admin', expiresAt: PAST_EXPIRY });
    await restore;

    auth.handleUnauthorized();

    expect(auth.status()).toBe('anonymous');
    expect(auth.loginName()).toBeNull();
    expect(addMessage).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { returnUrl: router.url },
    });
  });

  it('expires the local session shortly before expiresAt', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-31T12:00:00.000Z'));
    const { auth, http, router } = setup();
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const expiresAt = new Date(Date.now() + 10_000).toISOString();
    const restore = auth.restore();
    http.expectOne(SESSION_URL).flush({ login: 'admin', expiresAt });
    await restore;
    expect(auth.isAuthenticated()).toBe(true);

    vi.advanceTimersByTime(5_000);
    expect(auth.status()).toBe('anonymous');
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { returnUrl: router.url },
    });
  });
});
