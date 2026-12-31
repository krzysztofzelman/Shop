import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { providePrimeNG } from 'primeng/config';
import { vi } from 'vitest';
import { TranslationService } from '../../../core/i18n/translation.service';
import type { Order } from '../../../shared/models/order.model';
import { installTestStorage } from '../../../testing/test-storage';
import { OrderService } from '../order.service';
import { OrdersPage } from './orders-page';

interface OrdersPageHarness {
  orders(): Order[];
  loading(): boolean;
  loadError(): string | null;
  total(): number;
  retry(): void;
  formatDate(order: Order): string;
}

const sampleOrders: Order[] = [
  { id: 3, date: '2026-12-31T08:00:00' },
  { id: 2, date: '2026-12-30T10:15:00' },
];

function setup(getAll = vi.fn().mockResolvedValue(sampleOrders)) {
  const orderService = { getAll };

  TestBed.configureTestingModule({
    imports: [OrdersPage],
    providers: [
      provideRouter([]),
      providePrimeNG(),
      { provide: OrderService, useValue: orderService },
    ],
  });

  const fixture = TestBed.createComponent(OrdersPage);
  fixture.detectChanges();

  return {
    fixture,
    component: fixture.componentInstance as unknown as OrdersPageHarness,
    orderService,
  };
}

async function settle(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) {
  await fixture.whenStable();
  fixture.detectChanges();
  await Promise.resolve();
  fixture.detectChanges();
}

describe('OrdersPage', () => {
  beforeEach(() => {
    installTestStorage();
    window.localStorage.clear();
  });

  it('loads real orders and renders ids, dates and detail links', async () => {
    const { fixture, component, orderService } = setup();
    await settle(fixture);

    expect(orderService.getAll).toHaveBeenCalledTimes(1);
    expect(component.orders()).toEqual(sampleOrders);
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('30.12.2026');
    expect(text).toContain('31.12.2026');
    expect(text).toContain('Liczba zamówień: 2');

    const links = Array.from(
      fixture.nativeElement.querySelectorAll('a.orders-details-link') as NodeListOf<HTMLAnchorElement>,
    );
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/orders/3', '/orders/2']);
  });

  it('shows the loading state while the request is pending', async () => {
    let resolveOrders: (orders: Order[]) => void = () => {};
    const pending = new Promise<Order[]>((resolve) => {
      resolveOrders = resolve;
    });
    const { fixture, component } = setup(vi.fn().mockReturnValueOnce(pending));

    expect(component.loading()).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Ładowanie…');

    resolveOrders(sampleOrders);
    await settle(fixture);

    expect(component.loading()).toBe(false);
  });

  it('shows the empty state when there are no orders', async () => {
    const { fixture, component } = setup(vi.fn().mockResolvedValue([]));
    await settle(fixture);

    expect(component.orders()).toEqual([]);
    expect(fixture.nativeElement.textContent).toContain('Brak zamówień.');
    expect(fixture.nativeElement.textContent).toContain('Liczba zamówień: 0');
  });

  it('shows a translated error with retry when loading fails', async () => {
    const getAll = vi
      .fn()
      .mockRejectedValueOnce(new HttpErrorResponse({ status: 500, statusText: 'Server Error' }))
      .mockResolvedValueOnce(sampleOrders);
    const { fixture, component } = setup(getAll);
    await settle(fixture);

    expect(component.loadError()).toBe('Błąd serwera. Spróbuj ponownie później.');
    expect(fixture.nativeElement.textContent).toContain('Błąd serwera');

    component.retry();
    await settle(fixture);

    expect(getAll).toHaveBeenCalledTimes(2);
    expect(component.loadError()).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Liczba zamówień: 2');
  });

  it('switches interface texts to English', async () => {
    const { fixture } = setup();
    await settle(fixture);

    const translation = TestBed.inject(TranslationService);
    translation.setLanguage('en');
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Browse orders and manage their items.');
    expect(text).toContain('Details');
    expect(text).toContain('Orders: 2');
  });
});
