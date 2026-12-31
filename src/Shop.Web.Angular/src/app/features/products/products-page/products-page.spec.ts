import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ConfirmationService, MessageService, type Confirmation } from 'primeng/api';
import { providePrimeNG } from 'primeng/config';
import { vi } from 'vitest';
import { TranslationService } from '../../../core/i18n/translation.service';
import type { Product } from '../../../shared/models/product.model';
import { installTestStorage } from '../../../testing/test-storage';
import { ProductFormDialog } from '../product-form-dialog/product-form-dialog';
import { ProductService } from '../product.service';
import { ProductsPage } from './products-page';

interface ProductsPageHarness {
  products(): Product[];
  total(): number;
  page(): number;
  loading(): boolean;
  searchInput(): string;
  searchTerm(): string;
  onSearchInput(event: Event): void;
  dialogVisible(): boolean;
  editingProduct(): Product | null;
  loadError(): string | null;
  formError(): string | null;
  submitSearch(): void;
  clearSearch(): void;
  onPage(event: { first: number; rows: number }): void;
  retry(): void;
  openCreate(): void;
  openEdit(product: Product): void;
  setDialogVisible(visible: boolean): void;
  saveProduct(payload: { name: string; quantity: number; price: number }): Promise<void>;
  confirmDelete(product: Product): void;
}

const sampleProduct: Product = { id: 1, name: 'Widget', quantity: 2, price: 10.5 };

function setup(
  getPaged = vi.fn().mockResolvedValue({ items: [sampleProduct], total: 1 }),
) {
  const productService = {
    getPaged,
    create: vi.fn().mockResolvedValue(undefined),
    update: vi.fn().mockResolvedValue(undefined),
    delete: vi.fn().mockResolvedValue(undefined),
  };
  const messages = { add: vi.fn() };

  TestBed.configureTestingModule({
    imports: [ProductsPage],
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      providePrimeNG(),
      { provide: ProductService, useValue: productService },
      ConfirmationService,
      { provide: MessageService, useValue: messages },
    ],
  });

  const confirmationService = TestBed.inject(ConfirmationService);
  const confirmations: Confirmation[] = [];
  vi.spyOn(confirmationService, 'confirm').mockImplementation((confirmation: Confirmation) => {
    confirmations.push(confirmation);
    return confirmationService;
  });

  const fixture = TestBed.createComponent(ProductsPage);
  fixture.detectChanges();

  return {
    fixture,
    component: fixture.componentInstance as unknown as ProductsPageHarness,
    productService,
    confirmationService,
    confirmations,
    messages,
  };
}

async function settle(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) {
  await fixture.whenStable();
  fixture.detectChanges();
  await Promise.resolve();
  fixture.detectChanges();
}

describe('ProductsPage', () => {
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

  it('loads products from the API and renders net values, gross prices and the page sum', async () => {
    const { fixture, productService } = setup();
    await settle(fixture);

    expect(productService.getPaged).toHaveBeenCalledWith(1, '');
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Widget');
    expect(text).toContain('21,00 zł');
    expect(text).toContain('12,92 zł');
    expect(text).toContain('Suma na stronie');
    expect(text).toContain('Liczba produktów: 1');
  });

  it('sends the search term to the server and resets to the first page', async () => {
    const getPaged = vi.fn().mockResolvedValue({ items: [sampleProduct], total: 12 });
    const { fixture, component } = setup(getPaged);
    await settle(fixture);
    getPaged.mockClear();

    component.onPage({ first: 10, rows: 10 });
    await settle(fixture);
    expect(getPaged).toHaveBeenLastCalledWith(2, '');

    const searchEvent = { target: { value: '  wid  ' } } as unknown as Event;
    component.onSearchInput(searchEvent);
    component.submitSearch();
    await settle(fixture);

    expect(getPaged).toHaveBeenLastCalledWith(1, 'wid');
    expect(component.searchTerm()).toBe('wid');
    expect(component.page()).toBe(1);

    getPaged.mockClear();
    component.clearSearch();
    await settle(fixture);
    expect(getPaged).toHaveBeenLastCalledWith(1, '');
    expect(component.searchInput()).toBe('');
  });

  it('submits the search form from the DOM without reloading the page', async () => {
    const getPaged = vi.fn().mockResolvedValue({ items: [sampleProduct], total: 1 });
    const { fixture } = setup(getPaged);
    await settle(fixture);
    getPaged.mockClear();

    const input = fixture.nativeElement.querySelector('.products-search__field input') as HTMLInputElement;
    input.value = 'abc';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();

    const form = fixture.nativeElement.querySelector('form.products-search') as HTMLFormElement;
    const submitEvent = new Event('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(submitEvent);
    await settle(fixture);

    expect(submitEvent.defaultPrevented).toBe(true);
    expect(getPaged).toHaveBeenCalledWith(1, 'abc');
  });

  it('requests the selected server page from the paginator', async () => {
    const getPaged = vi.fn().mockResolvedValue({ items: [sampleProduct], total: 12 });
    const { fixture, component } = setup(getPaged);
    await settle(fixture);
    getPaged.mockClear();

    component.onPage({ first: 10, rows: 10 });
    await settle(fixture);

    expect(getPaged).toHaveBeenCalledWith(2, '');
    expect(component.page()).toBe(2);
  });

  it('shows the empty state when there are no products', async () => {
    const { fixture } = setup(vi.fn().mockResolvedValue({ items: [], total: 0 }));
    await settle(fixture);

    expect(fixture.nativeElement.textContent).toContain('Brak produktów. Dodaj pierwszy produkt.');
  });

  it('shows a translated error with a retry action when loading fails', async () => {
    const getPaged = vi
      .fn()
      .mockRejectedValueOnce(new HttpErrorResponse({ status: 500, statusText: 'Server Error' }))
      .mockResolvedValueOnce({ items: [sampleProduct], total: 1 });
    const { fixture, component } = setup(getPaged);
    await settle(fixture);

    expect(component.loadError()).toBe('Błąd serwera. Spróbuj ponownie później.');
    expect(fixture.nativeElement.textContent).toContain('Błąd serwera');

    component.retry();
    await settle(fixture);

    expect(getPaged).toHaveBeenCalledTimes(2);
    expect(component.loadError()).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Widget');
  });

  it('creates a product, shows a toast and reloads the list', async () => {
    const { fixture, component, productService, messages } = setup();
    await settle(fixture);
    productService.getPaged.mockClear();

    component.openCreate();
    expect(component.dialogVisible()).toBe(true);
    expect(component.editingProduct()).toBeNull();

    await component.saveProduct({ name: 'New', quantity: 3, price: 12.5 });
    await settle(fixture);

    expect(productService.create).toHaveBeenCalledWith({ name: 'New', quantity: 3, price: 12.5 });
    expect(component.dialogVisible()).toBe(false);
    expect(productService.getPaged).toHaveBeenCalledWith(1, '');
    expect(messages.add).toHaveBeenCalledWith(
      expect.objectContaining({ severity: 'success', detail: 'Produkt został dodany.' }),
    );
  });

  it('edits a product and sends PUT with the product id', async () => {
    const { fixture, component, productService, messages } = setup();
    await settle(fixture);
    productService.getPaged.mockClear();

    component.openEdit(sampleProduct);
    expect(component.editingProduct()).toEqual(sampleProduct);
    expect(component.dialogVisible()).toBe(true);

    await component.saveProduct({ name: 'Renamed', quantity: 4, price: 8.25 });
    await settle(fixture);

    expect(productService.update).toHaveBeenCalledWith(1, { name: 'Renamed', quantity: 4, price: 8.25 });
    expect(messages.add).toHaveBeenCalledWith(
      expect.objectContaining({ severity: 'success', detail: 'Produkt został zaktualizowany.' }),
    );
  });

  it('shows the backend validation message inside the form dialog', async () => {
    const { fixture, component, productService } = setup();
    await settle(fixture);
    productService.create.mockRejectedValueOnce(
      new HttpErrorResponse({ status: 400, statusText: 'Bad Request', error: 'Name is required' }),
    );

    component.openCreate();
    await component.saveProduct({ name: 'x', quantity: 1, price: 1 });
    await settle(fixture);

    expect(component.dialogVisible()).toBe(true);
    expect(component.formError()).toBe('Nazwa jest wymagana.');
  });

  it('asks for confirmation before deleting and reloads after acceptance', async () => {
    const { fixture, component, productService, confirmationService, confirmations, messages } = setup();
    await settle(fixture);
    productService.getPaged.mockClear();

    component.confirmDelete(sampleProduct);
    expect(confirmationService.confirm).toHaveBeenCalledTimes(1);
    expect(confirmations[0].message).toContain('Widget');

    confirmations[0].accept?.();
    await settle(fixture);

    expect(productService.delete).toHaveBeenCalledWith(1);
    expect(productService.getPaged).toHaveBeenCalledWith(1, '');
    expect(messages.add).toHaveBeenCalledWith(
      expect.objectContaining({ severity: 'success', detail: 'Produkt został usunięty.' }),
    );
  });

  it('switches interface texts and currency formatting to English', async () => {
    const { fixture } = setup();
    await settle(fixture);

    const translation = TestBed.inject(TranslationService);
    translation.setLanguage('en');
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Add product');
    expect(text).toContain('21.00 PLN');
    expect(text).toContain('Products: 1');
  });

  it('passes the edited product into the product form dialog', async () => {
    const { fixture, component } = setup();
    await settle(fixture);

    component.openEdit(sampleProduct);
    fixture.detectChanges();

    const dialog = fixture.debugElement.query((element) => element.componentInstance instanceof ProductFormDialog);
    expect(dialog).not.toBeNull();
  });
});
