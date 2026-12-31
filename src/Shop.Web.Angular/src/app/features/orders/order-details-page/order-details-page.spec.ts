import { HttpErrorResponse } from '@angular/common/http';
import type { FormControl, FormGroup } from '@angular/forms';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import { providePrimeNG } from 'primeng/config';
import { vi } from 'vitest';
import { TranslationService } from '../../../core/i18n/translation.service';
import type { Order } from '../../../shared/models/order.model';
import type { OrderItem } from '../../../shared/models/order-item.model';
import type { Product } from '../../../shared/models/product.model';
import { installTestStorage } from '../../../testing/test-storage';
import { ProductService } from '../../products/product.service';
import type { GroupedOrderItem } from '../order-calculations';
import { OrderService } from '../order.service';
import { OrderDetailsPage } from './order-details-page';

interface OrderDetailsHarness {
  orderId(): number | null;
  order(): Order | null;
  items(): OrderItem[];
  products(): Product[];
  loading(): boolean;
  notFound(): boolean;
  loadError(): string | null;
  adding(): boolean;
  addError(): string | null;
  groupedItems(): GroupedOrderItem[];
  orderSum(): number;
  itemsCount(): number;
  productControl: FormControl<number | null>;
  quantityControl: FormControl<number | null>;
  addForm: FormGroup;
  retry(): void;
  submitAddItem(): Promise<void>;
}

const sampleOrder: Order = { id: 7, date: '2026-12-30T10:15:00' };

const sampleProducts: Product[] = Array.from({ length: 12 }, (_, index) => ({
  id: index + 1,
  name: `Product ${String(index + 1).padStart(2, '0')}`,
  quantity: 5,
  price: (index + 1) * 1.5,
}));

const sampleItems: OrderItem[] = [
  { id: 1, orderId: 7, productId: 1, productName: 'Product 01', quantity: 2, price: 10 },
  { id: 2, orderId: 7, productId: 1, productName: 'Product 01', quantity: 1, price: 10 },
  { id: 3, orderId: 7, productId: 12, productName: 'Product 12', quantity: 1, price: 5.5 },
  { id: 4, orderId: 7, productId: 1, productName: 'Product 01', quantity: 1, price: 12 },
];

interface SetupOverrides {
  routeId?: string | null;
  getById?: ReturnType<typeof vi.fn>;
  getItems?: ReturnType<typeof vi.fn>;
  addItem?: ReturnType<typeof vi.fn>;
  getOptions?: ReturnType<typeof vi.fn>;
}

function setup(overrides: SetupOverrides = {}) {
  const orderService = {
    getAll: vi.fn(),
    getById: overrides.getById ?? vi.fn().mockResolvedValue(sampleOrder),
    getItems: overrides.getItems ?? vi.fn().mockResolvedValue(sampleItems),
    addItem: overrides.addItem ?? vi.fn().mockResolvedValue(undefined),
  };
  const productService = {
    getOptions: overrides.getOptions ?? vi.fn().mockResolvedValue(sampleProducts),
    getPaged: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const messages = { add: vi.fn() };
  const routeId = 'routeId' in overrides ? overrides.routeId : '7';
  const paramMap = convertToParamMap(routeId === null ? {} : { id: routeId });

  TestBed.configureTestingModule({
    imports: [OrderDetailsPage],
    providers: [
      provideRouter([]),
      providePrimeNG(),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap } } },
      { provide: OrderService, useValue: orderService },
      { provide: ProductService, useValue: productService },
      { provide: MessageService, useValue: messages },
    ],
  });

  const fixture = TestBed.createComponent(OrderDetailsPage);
  fixture.detectChanges();

  return {
    fixture,
    component: fixture.componentInstance as unknown as OrderDetailsHarness,
    orderService,
    productService,
    messages,
  };
}

async function settle(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) {
  await fixture.whenStable();
  fixture.detectChanges();
  await Promise.resolve();
  fixture.detectChanges();
}

describe('OrderDetailsPage', () => {
  beforeEach(() => {
    installTestStorage();
    window.localStorage.clear();
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      };
    }
  });

  it('loads the order, its items and the full product options, then renders grouped totals', async () => {
    const { fixture, component, orderService, productService } = setup();
    await settle(fixture);

    expect(orderService.getById).toHaveBeenCalledWith(7);
    expect(orderService.getItems).toHaveBeenCalledWith(7);
    expect(productService.getOptions).toHaveBeenCalledTimes(1);
    expect(component.products()).toHaveLength(12);
    expect(component.groupedItems()).toHaveLength(3);
    expect(component.orderSum()).toBe(47.5);
    expect(component.itemsCount()).toBe(3);

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Zamówienie #7');
    expect(text).toContain('Data zamówienia: 30.12.2026');
    expect(text).toContain('Product 12');
    expect(text).toContain('47,50 zł');
    expect(text).toContain('Pozycje: 3');
  });

  it('keeps the stored item price and shows a fallback for a deleted product', async () => {
    const getItems = vi.fn().mockResolvedValue([
      { id: 1, orderId: 7, productId: 99, productName: null, quantity: 2, price: 13.25 },
    ]);
    const { fixture, component } = setup({ getItems });
    await settle(fixture);

    expect(component.orderSum()).toBe(26.5);
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Usunięty produkt (#99)');
    expect(text).toContain('26,50 zł');
  });

  it('shows a localized not-found state for an invalid order identifier without calling the API', async () => {
    const { fixture, component, orderService, productService } = setup({ routeId: 'abc' });
    await settle(fixture);

    expect(component.notFound()).toBe(true);
    expect(orderService.getById).not.toHaveBeenCalled();
    expect(productService.getOptions).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Nie znaleziono zamówienia.');
  });

  it('shows a localized not-found state when the order returns 404', async () => {
    const getById = vi.fn().mockRejectedValue(new HttpErrorResponse({ status: 404 }));
    const { fixture, component } = setup({ getById });
    await settle(fixture);

    expect(component.notFound()).toBe(true);
    expect(component.loadError()).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Nie znaleziono zamówienia.');
  });

  it('shows an error with retry when loading details fails', async () => {
    const getById = vi
      .fn()
      .mockRejectedValueOnce(new HttpErrorResponse({ status: 500 }))
      .mockResolvedValueOnce(sampleOrder);
    const { fixture, component } = setup({ getById });
    await settle(fixture);

    expect(component.loadError()).toBe('Błąd serwera. Spróbuj ponownie później.');
    expect(fixture.nativeElement.textContent).toContain('Błąd serwera');

    component.retry();
    await settle(fixture);

    expect(getById).toHaveBeenCalledTimes(2);
    expect(component.loadError()).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Product 12');
  });

  it('adds an item using only order, product and quantity, then reloads items', async () => {
    const addedItem: OrderItem = {
      id: 5,
      orderId: 7,
      productId: 12,
      productName: 'Product 12',
      quantity: 3,
      price: 18,
    };
    const getItems = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([addedItem]);
    const { fixture, component, orderService, messages } = setup({ getItems });
    await settle(fixture);

    component.productControl.setValue(12);
    component.quantityControl.setValue(3);
    await component.submitAddItem();
    await settle(fixture);

    expect(orderService.addItem).toHaveBeenCalledTimes(1);
    const payload = orderService.addItem.mock.calls[0][0] as Record<string, unknown>;
    expect(payload).toEqual({ orderId: 7, productId: 12, quantity: 3 });
    expect(payload).not.toHaveProperty('price');
    expect(getItems).toHaveBeenCalledTimes(2);
    expect(component.items()).toEqual([addedItem]);
    expect(component.quantityControl.value).toBe(1);
    expect(messages.add).toHaveBeenCalledWith(
      expect.objectContaining({ severity: 'success', detail: 'Pozycja została dodana.' }),
    );
    expect(fixture.nativeElement.textContent).toContain('18,00 zł');
  });

  it('validates the selected product and the quantity before sending a request', async () => {
    const { fixture, component, orderService } = setup();
    await settle(fixture);

    await component.submitAddItem();
    fixture.detectChanges();
    expect(orderService.addItem).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Wybierz produkt.');

    component.productControl.setValue(1);
    component.quantityControl.setValue(0);
    await component.submitAddItem();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Ilość musi być większa od zera.');

    component.quantityControl.setValue(1.5);
    await component.submitAddItem();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Ilość musi być liczbą całkowitą.');
    expect(orderService.addItem).not.toHaveBeenCalled();
  });

  it('maps backend validation errors to translated messages', async () => {
    const addItem = vi
      .fn()
      .mockRejectedValue(new HttpErrorResponse({ status: 400, error: 'Product does not exist.' }));
    const { fixture, component } = setup({ addItem });
    await settle(fixture);

    component.productControl.setValue(99);
    component.quantityControl.setValue(1);
    await component.submitAddItem();
    fixture.detectChanges();

    expect(component.addError()).toBe('Wybrany produkt nie istnieje.');
    expect(fixture.nativeElement.textContent).toContain('Wybrany produkt nie istnieje.');
  });

  it('switches interface texts and currency formatting to English', async () => {
    const { fixture } = setup();
    await settle(fixture);

    const translation = TestBed.inject(TranslationService);
    translation.setLanguage('en');
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Order #7');
    expect(text).toContain('Order items');
    expect(text).toContain('Add item');
    expect(text).toContain('Items: 3');
    expect(text).toContain('47.50 PLN');
  });
});
