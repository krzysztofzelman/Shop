import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import { providePrimeNG } from 'primeng/config';
import { vi } from 'vitest';
import { csrfInterceptor } from '../../../core/auth/csrf.interceptor';
import { installTestStorage } from '../../../testing/test-storage';
import { LoginPage } from './login-page';

interface LoginPageHarness {
  submit(): Promise<void>;
  form: {
    setValue(value: { login: string; password: string }): void;
  };
}

function setup(returnUrl: string | null = null) {
  TestBed.configureTestingModule({
    imports: [LoginPage],
    providers: [
      provideRouter([]),
      provideHttpClient(withInterceptors([csrfInterceptor])),
      provideHttpClientTesting(),
      providePrimeNG(),
      MessageService,
      {
        provide: ActivatedRoute,
        useValue: {
          snapshot: {
            queryParamMap: convertToParamMap(returnUrl ? { returnUrl } : {}),
          },
        },
      },
    ],
  });

  const fixture = TestBed.createComponent(LoginPage);
  fixture.detectChanges();

  return {
    fixture,
    component: fixture.componentInstance as unknown as LoginPageHarness,
    http: TestBed.inject(HttpTestingController),
    router: TestBed.inject(Router),
  };
}

function fillForm(component: LoginPageHarness, login: string, password: string): void {
  component.form.setValue({ login, password });
}

describe('LoginPage', () => {
  beforeEach(() => {
    installTestStorage();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('renders the login form and the required message when redirected', () => {
    const { fixture, http } = setup('/products');
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('Logowanie');
    expect(text).toContain('Zaloguj się, żeby zobaczyć tę stronę.');
    expect(fixture.nativeElement.querySelector('#login')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('#password')).not.toBeNull();
    http.verify();
  });

  it('shows validation messages and sends no request for an empty form', async () => {
    const { fixture, component, http } = setup();

    await component.submit();
    http.expectNone('/api/Session');
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Podaj login.');
    expect(text).toContain('Podaj hasło.');
    http.verify();
  });

  it('logs in through POST /api/Session and returns to returnUrl', async () => {
    const { fixture, component, http, router } = setup('/orders');
    const navigateByUrl = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    fillForm(component, 'admin', 'secret123');

    const submit = component.submit();
    const post = http.expectOne('/api/Session');
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({ login: 'admin', password: 'secret123' });
    expect(post.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
    expect(post.request.headers.has('X-Token')).toBe(false);
    post.flush(null, { status: 204, statusText: 'No Content' });

    await Promise.resolve();
    await Promise.resolve();

    const probe = http.expectOne('/api/Session');
    expect(probe.request.method).toBe('GET');
    probe.flush({ login: 'admin', expiresAt: '2026-01-01T00:00:00.000Z' });
    await submit;

    expect(navigateByUrl).toHaveBeenCalledWith('/orders');
    fixture.detectChanges();
    expect((fixture.nativeElement.textContent as string).includes('Nieprawidłowy')).toBe(false);
    http.verify();
  });

  it('shows a translated error for invalid credentials', async () => {
    const { fixture, component, http } = setup();
    fillForm(component, 'admin', 'wrong');

    const submit = component.submit();
    http.expectOne('/api/Session').flush(null, { status: 401, statusText: 'Unauthorized' });
    await submit;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Nieprawidłowy login lub hasło.');
    http.verify();
  });

  it('shows the lockout message with seconds for 429 responses', async () => {
    const { fixture, component, http } = setup();
    fillForm(component, 'admin', 'wrong');

    const submit = component.submit();
    http.expectOne('/api/Session').flush('Too many failed login attempts.', {
      status: 429,
      statusText: 'Too Many Requests',
      headers: { 'Retry-After': '60' },
    });
    await submit;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('60');
    http.verify();
  });

  it('ignores an external returnUrl and falls back to products', async () => {
    const { component, http, router } = setup('//evil.example');
    const navigateByUrl = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    fillForm(component, 'admin', 'secret123');

    const submit = component.submit();
    http.expectOne('/api/Session').flush(null, { status: 204, statusText: 'No Content' });
    await Promise.resolve();
    await Promise.resolve();
    http.expectOne('/api/Session').flush({ login: 'admin', expiresAt: '2026-01-01T00:00:00.000Z' });
    await submit;

    expect(navigateByUrl).toHaveBeenCalledWith('/products');
    http.verify();
  });
});
