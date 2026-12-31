import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  type ActivatedRouteSnapshot,
  Router,
  type RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';
import { MessageService } from 'primeng/api';
import { providePrimeNG } from 'primeng/config';
import { installTestStorage } from '../../testing/test-storage';
import { AuthService } from './auth.service';
import { authGuard, guestGuard } from './auth.guard';

const SESSION_URL = '/api/Session';

function setup() {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      providePrimeNG(),
      MessageService,
    ],
  });

  return {
    auth: TestBed.inject(AuthService),
    http: TestBed.inject(HttpTestingController),
    router: TestBed.inject(Router),
  };
}

async function establishSession(
  auth: AuthService,
  http: HttpTestingController,
  authenticated: boolean,
): Promise<void> {
  const restore = auth.restore();
  const request = http.expectOne(SESSION_URL);

  if (authenticated) {
    request.flush({ login: 'admin', expiresAt: '2026-01-01T00:00:00.000Z' });
  } else {
    request.flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });
  }

  await restore;
}

describe('authGuard', () => {
  beforeEach(() => {
    installTestStorage();
    window.localStorage.clear();
  });

  it('allows an authenticated user', async () => {
    const { auth, http } = setup();
    await establishSession(auth, http, true);

    const result = TestBed.runInInjectionContext(() =>
      authGuard({} as ActivatedRouteSnapshot, { url: '/products' } as RouterStateSnapshot),
    );

    expect(result).toBe(true);
  });

  it('redirects an anonymous user to login with returnUrl', async () => {
    const { auth, http, router } = setup();
    await establishSession(auth, http, false);

    const result = TestBed.runInInjectionContext(() =>
      authGuard({} as ActivatedRouteSnapshot, { url: '/products?page=2' } as RouterStateSnapshot),
    );

    expect(result instanceof UrlTree).toBe(true);
    expect(router.serializeUrl(result as UrlTree)).toBe('/login?returnUrl=%2Fproducts%3Fpage%3D2');
  });
});

describe('guestGuard', () => {
  beforeEach(() => {
    installTestStorage();
    window.localStorage.clear();
  });

  it('allows an anonymous user to open the login page', async () => {
    const { auth, http } = setup();
    await establishSession(auth, http, false);

    const result = TestBed.runInInjectionContext(() =>
      guestGuard({} as ActivatedRouteSnapshot, { url: '/login' } as RouterStateSnapshot),
    );
    expect(result).toBe(true);
  });

  it('redirects an authenticated user away from login', async () => {
    const { auth, http, router } = setup();
    await establishSession(auth, http, true);

    const result = TestBed.runInInjectionContext(() =>
      guestGuard({} as ActivatedRouteSnapshot, { url: '/login' } as RouterStateSnapshot),
    );
    expect(result instanceof UrlTree).toBe(true);
    expect(router.serializeUrl(result as UrlTree)).toBe('/products');
  });
});
