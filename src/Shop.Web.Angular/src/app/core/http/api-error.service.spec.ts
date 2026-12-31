import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { providePrimeNG } from 'primeng/config';
import { installTestStorage } from '../../testing/test-storage';
import { ApiErrorService } from './api-error.service';

function setup() {
  TestBed.configureTestingModule({
    providers: [providePrimeNG()],
  });
  return TestBed.inject(ApiErrorService);
}

function httpError(status: number, body: unknown = null, headers: Record<string, string> = {}) {
  return new HttpErrorResponse({
    status,
    statusText: '',
    error: body,
    headers: new HttpHeaders(headers),
  });
}

describe('ApiErrorService', () => {
  beforeEach(() => {
    installTestStorage();
    window.localStorage.clear();
  });

  it('maps network and authorization errors to translated messages', () => {
    const service = setup();

    expect(service.fromHttpError(httpError(0)).message).toContain('Brak połączenia');
    expect(service.fromHttpError(httpError(401)).message).toContain('Brak autoryzacji');
    expect(service.fromHttpError(httpError(403)).message).toContain('Brak uprawnień');
    expect(service.fromHttpError(httpError(404)).message).toContain('Nie znaleziono');
    expect(service.fromHttpError(httpError(500)).message).toContain('Błąd serwera');
  });

  it('uses the server text for 400 responses when present', () => {
    const service = setup();

    expect(service.fromHttpError(httpError(400, 'Name is required')).message).toBe('Name is required');
    expect(service.fromHttpError(httpError(400, '')).message).toBe('Nieprawidłowe dane żądania.');
  });

  it('reads Retry-After from 429 responses', () => {
    const service = setup();

    const withHeader = service.fromHttpError(httpError(429, null, { 'Retry-After': '45' }));
    expect(withHeader.retryAfterSeconds).toBe(45);
    expect(withHeader.message).toContain('45');

    const withoutHeader = service.fromHttpError(httpError(429));
    expect(withoutHeader.retryAfterSeconds).toBeNull();
    expect(withoutHeader.message).toContain('później');
  });
});
