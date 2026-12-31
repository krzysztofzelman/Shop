import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MessageService } from 'primeng/api';
import { Button } from 'primeng/button';
import { InputNumber } from 'primeng/inputnumber';
import { Message } from 'primeng/message';
import { Select } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { APP_CONFIG } from '../../../core/config/app-config';
import { ApiErrorService } from '../../../core/http/api-error.service';
import { TranslationService } from '../../../core/i18n/translation.service';
import type { TranslationKey } from '../../../core/i18n/translation.model';
import { PageHeader } from '../../../shared/components/page-header/page-header';
import type { Order } from '../../../shared/models/order.model';
import type { OrderItem, OrderItemPayload } from '../../../shared/models/order-item.model';
import type { Product } from '../../../shared/models/product.model';
import { formatMoney, lineTotal } from '../../../shared/utils/pricing';
import { ProductService } from '../../products/product.service';
import {
  type GroupedOrderItem,
  formatOrderDate,
  groupOrderItems,
  orderTotal,
} from '../order-calculations';
import { wholeNumberValidator } from '../order-item.validators';
import { OrderService } from '../order.service';

interface ProductOption {
  id: number;
  label: string;
}

@Component({
  selector: 'app-order-details-page',
  imports: [Button, InputNumber, Message, PageHeader, ReactiveFormsModule, RouterLink, Select, TableModule],
  templateUrl: './order-details-page.html',
  styleUrl: './order-details-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrderDetailsPage implements OnInit {
  protected readonly i18n = inject(TranslationService);

  private readonly route = inject(ActivatedRoute);
  private readonly orderService = inject(OrderService);
  private readonly productService = inject(ProductService);
  private readonly apiError = inject(ApiErrorService);
  private readonly messages = inject(MessageService);

  protected readonly orderId = signal<number | null>(null);
  protected readonly order = signal<Order | null>(null);
  protected readonly items = signal<OrderItem[]>([]);
  protected readonly products = signal<Product[]>([]);
  protected readonly loading = signal(false);
  protected readonly notFound = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly adding = signal(false);
  protected readonly addError = signal<string | null>(null);

  protected readonly productControl = new FormControl<number | null>(null, [
    Validators.required,
    Validators.min(1),
  ]);
  protected readonly quantityControl = new FormControl<number | null>(1, [
    Validators.required,
    Validators.min(1),
    wholeNumberValidator,
  ]);
  protected readonly addForm = new FormGroup({
    productId: this.productControl,
    quantity: this.quantityControl,
  });

  protected readonly groupedItems = computed(() => groupOrderItems(this.items()));
  protected readonly orderSum = computed(() => orderTotal(this.items()));
  protected readonly orderSumText = computed(() => formatMoney(this.orderSum(), this.i18n.language()));
  protected readonly itemsCount = computed(() => this.groupedItems().length);
  protected readonly hasProducts = computed(() => this.products().length > 0);
  protected readonly productOptions = computed<ProductOption[]>(() =>
    this.products().map((product) => ({
      id: product.id,
      label: `${product.name} — ${formatMoney(product.price, this.i18n.language())}`,
    })),
  );
  protected readonly titleText = computed(() => {
    const id = this.orderId();
    return id === null
      ? this.i18n.t('nav.orders')
      : this.i18n.t('orders.detailsTitle', { id });
  });
  protected readonly detailSubtitle = computed<string | undefined>(() => {
    const order = this.order();
    return order
      ? this.i18n.t('orders.detailsSubtitle', { date: formatOrderDate(order.date) })
      : undefined;
  });

  private loadSequence = 0;

  ngOnInit(): void {
    const parsedId = this.parseOrderId(this.route.snapshot.paramMap.get('id'));
    if (parsedId === null) {
      this.notFound.set(true);
      return;
    }

    this.orderId.set(parsedId);
    void this.load();
  }

  protected retry(): void {
    void this.load();
  }

  protected itemProductLabel(item: GroupedOrderItem): string {
    return item.productName ?? this.i18n.t('orders.deletedProduct', { id: item.productId });
  }

  protected money(value: number): string {
    return formatMoney(value, this.i18n.language());
  }

  protected lineValue(item: GroupedOrderItem): string {
    return this.money(lineTotal(item));
  }

  protected quantityErrorKey(): TranslationKey {
    if (this.quantityControl.hasError('wholeNumber')) {
      return 'orders.validation.quantityInteger';
    }
    if (this.quantityControl.hasError('min')) {
      return 'orders.validation.quantityPositive';
    }
    return 'orders.validation.quantityRequired';
  }

  protected async submitAddItem(): Promise<void> {
    if (this.adding()) {
      return;
    }

    if (this.addForm.invalid) {
      this.addForm.markAllAsTouched();
      return;
    }

    const orderId = this.orderId();
    const productId = this.productControl.value;
    const quantity = this.quantityControl.value;
    if (orderId === null || productId === null || quantity === null) {
      this.addForm.markAllAsTouched();
      return;
    }

    this.adding.set(true);
    this.addError.set(null);
    const payload: OrderItemPayload = { orderId, productId, quantity };

    try {
      await this.orderService.addItem(payload);
    } catch (error) {
      this.addError.set(this.mapAddError(error));
      this.adding.set(false);
      return;
    }

    this.messages.add({
      severity: 'success',
      summary: this.i18n.t('app.name'),
      detail: this.i18n.t('orders.itemAdded'),
      life: APP_CONFIG.toastLifeMs,
    });
    this.quantityControl.setValue(1);
    this.quantityControl.markAsPristine();
    this.quantityControl.markAsUntouched();

    try {
      const updatedItems = await this.orderService.getItems(orderId);
      this.items.set(updatedItems);
    } catch (error) {
      this.messages.add({
        severity: 'error',
        summary: this.i18n.t('error.genericTitle'),
        detail: this.mapLoadError(error),
        life: APP_CONFIG.toastLifeMs,
      });
    } finally {
      this.adding.set(false);
    }
  }

  private parseOrderId(value: string | null): number | null {
    if (!value || !/^[1-9]\d*$/.test(value)) {
      return null;
    }

    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }

  private async load(): Promise<void> {
    const id = this.orderId();
    if (id === null) {
      return;
    }

    const sequence = ++this.loadSequence;
    this.loading.set(true);
    this.loadError.set(null);
    this.notFound.set(false);

    try {
      const [order, items, products] = await Promise.all([
        this.orderService.getById(id),
        this.orderService.getItems(id),
        this.productService.getOptions(),
      ]);
      if (sequence !== this.loadSequence) {
        return;
      }

      this.order.set(order);
      this.items.set(items);
      this.products.set(products);
    } catch (error) {
      if (sequence !== this.loadSequence) {
        return;
      }

      this.order.set(null);
      this.items.set([]);
      this.products.set([]);
      if (error instanceof HttpErrorResponse && error.status === 404) {
        this.notFound.set(true);
        return;
      }
      this.loadError.set(this.mapLoadError(error));
    } finally {
      if (sequence === this.loadSequence) {
        this.loading.set(false);
      }
    }
  }

  private mapLoadError(error: unknown): string {
    if (!(error instanceof HttpErrorResponse)) {
      return this.i18n.t('orders.error.loadDetails');
    }

    return this.apiError.fromHttpError(error).message;
  }

  private mapAddError(error: unknown): string {
    if (!(error instanceof HttpErrorResponse)) {
      return this.i18n.t('orders.error.addItem');
    }

    if (error.status === 400) {
      const text = typeof error.error === 'string' ? error.error.trim() : '';
      if (/quantity must be greater/i.test(text)) {
        return this.i18n.t('orders.validation.quantityPositive');
      }
      if (/order id must be greater/i.test(text) || /order does not exist/i.test(text)) {
        return this.i18n.t('orders.error.orderNotFound');
      }
      if (/product id must be greater/i.test(text) || /product does not exist/i.test(text)) {
        return this.i18n.t('orders.error.productNotFound');
      }
      return this.i18n.t('error.badRequest');
    }

    return this.apiError.fromHttpError(error).message;
  }
}
