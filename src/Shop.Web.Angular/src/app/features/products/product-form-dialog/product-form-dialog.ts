import { ChangeDetectionStrategy, Component, computed, effect, inject, input, model, output } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Button } from 'primeng/button';
import { Dialog } from 'primeng/dialog';
import { InputNumber } from 'primeng/inputnumber';
import { InputText } from 'primeng/inputtext';
import { Message } from 'primeng/message';
import { TranslationService } from '../../../core/i18n/translation.service';
import type { TranslationKey } from '../../../core/i18n/translation.model';
import type { Product, ProductPayload } from '../../../shared/models/product.model';
import { parsePriceInput } from '../../../shared/utils/pricing';
import { integerValidator, nonBlankValidator, priceValidator } from '../product-form.validators';

@Component({
  selector: 'app-product-form-dialog',
  imports: [ReactiveFormsModule, Button, Dialog, InputNumber, InputText, Message],
  templateUrl: './product-form-dialog.html',
  styleUrl: './product-form-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductFormDialog {
  protected readonly i18n = inject(TranslationService);

  readonly visible = model(false);
  readonly product = input<Product | null>(null);
  readonly saving = input(false);
  readonly serverError = input<string | null>(null);
  readonly save = output<ProductPayload>();

  protected readonly nameControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, nonBlankValidator],
  });
  protected readonly quantityControl = new FormControl<number | null>(1, {
    validators: [Validators.required, Validators.min(1), integerValidator],
  });
  protected readonly priceControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, priceValidator],
  });
  protected readonly form = new FormGroup({
    name: this.nameControl,
    quantity: this.quantityControl,
    price: this.priceControl,
  });

  protected readonly dialogHeader = computed<TranslationKey>(() =>
    this.product() ? 'products.editTitle' : 'products.addTitle',
  );

  constructor() {
    effect(() => {
      if (this.visible()) {
        this.populate(this.product());
      }
    });
  }

  protected submit(): void {
    if (this.saving()) {
      return;
    }

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const quantity = this.quantityControl.value;
    const price = parsePriceInput(this.priceControl.value);
    if (quantity === null || price === null) {
      this.form.markAllAsTouched();
      return;
    }

    this.save.emit({
      name: this.nameControl.value.trim(),
      quantity,
      price,
    });
  }

  protected quantityErrorKey(): TranslationKey {
    if (this.quantityControl.hasError('integer')) {
      return 'products.validation.quantityInteger';
    }
    if (this.quantityControl.hasError('min')) {
      return 'products.validation.quantityPositive';
    }
    return 'products.validation.quantityRequired';
  }

  protected priceErrorKey(): TranslationKey {
    if (this.priceControl.hasError('pricePositive')) {
      return 'products.validation.pricePositive';
    }
    if (this.priceControl.hasError('priceFormat')) {
      return 'products.validation.priceFormat';
    }
    return 'products.validation.priceRequired';
  }

  private populate(product: Product | null): void {
    this.form.reset({
      name: product?.name ?? '',
      quantity: product?.quantity ?? 1,
      price: product ? String(product.price) : '',
    });
  }
}
