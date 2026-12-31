import type { FormControl, FormGroup } from '@angular/forms';
import { TestBed } from '@angular/core/testing';
import { providePrimeNG } from 'primeng/config';
import type { Product, ProductPayload } from '../../../shared/models/product.model';
import { installTestStorage } from '../../../testing/test-storage';
import { ProductFormDialog } from './product-form-dialog';

interface ProductFormDialogHarness {
  form: FormGroup;
  nameControl: FormControl<string>;
  quantityControl: FormControl<number | null>;
  priceControl: FormControl<string>;
  submit(): void;
}

function setup() {
  TestBed.configureTestingModule({
    imports: [ProductFormDialog],
    providers: [providePrimeNG()],
  });

  const fixture = TestBed.createComponent(ProductFormDialog);
  const saved: ProductPayload[] = [];
  fixture.componentInstance.save.subscribe((payload) => saved.push(payload));

  return {
    fixture,
    component: fixture.componentInstance as unknown as ProductFormDialogHarness,
    instance: fixture.componentInstance,
    saved,
  };
}

describe('ProductFormDialog', () => {
  beforeEach(() => {
    installTestStorage();
    window.localStorage.clear();
  });

  it('validates the form before emitting a payload', () => {
    const { fixture, component, instance, saved } = setup();
    fixture.componentRef.setInput('visible', true);
    fixture.detectChanges();

    component.form.reset({ name: '   ', quantity: 0, price: 'abc' });
    component.submit();
    fixture.detectChanges();

    expect(saved).toHaveLength(0);
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Nazwa jest wymagana.');
    expect(text).toContain('Ilość musi być większa od zera.');
    expect(text).toContain('Podaj poprawną cenę');
    expect(instance.visible()).toBe(true);
  });

  it('parses a comma price and trims the product name before saving', () => {
    const { fixture, component, saved } = setup();
    fixture.componentRef.setInput('visible', true);
    fixture.detectChanges();

    component.form.reset({ name: '  Widget  ', quantity: 3, price: '12,50' });
    component.submit();

    expect(saved).toEqual([{ name: 'Widget', quantity: 3, price: 12.5 }]);
  });

  it('rejects fractional quantities and non-positive prices', () => {
    const { component, saved } = setup();

    component.form.reset({ name: 'Widget', quantity: 1.5, price: '12' });
    component.submit();
    expect(saved).toHaveLength(0);

    component.form.reset({ name: 'Widget', quantity: 1, price: '0' });
    component.submit();
    expect(saved).toHaveLength(0);
  });

  it('populates the form when editing an existing product', () => {
    const { fixture, component, instance } = setup();
    const product: Product = { id: 5, name: 'Camera', quantity: 4, price: 199.99 };

    fixture.componentRef.setInput('product', product);
    fixture.componentRef.setInput('visible', true);
    fixture.detectChanges();

    expect(component.nameControl.value).toBe('Camera');
    expect(component.quantityControl.value).toBe(4);
    expect(component.priceControl.value).toBe('199.99');
    expect(fixture.nativeElement.textContent).toContain('Edytuj produkt');
    expect(instance.visible()).toBe(true);
  });

  it('does not emit while a save is already in progress', () => {
    const { fixture, component, saved } = setup();
    fixture.componentRef.setInput('visible', true);
    fixture.componentRef.setInput('saving', true);
    fixture.detectChanges();

    component.form.reset({ name: 'Widget', quantity: 1, price: '10' });
    component.submit();

    expect(saved).toHaveLength(0);
  });
});
