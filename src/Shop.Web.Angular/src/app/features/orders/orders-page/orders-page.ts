import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Button } from 'primeng/button';
import { Message } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { ApiErrorService } from '../../../core/http/api-error.service';
import { TranslationService } from '../../../core/i18n/translation.service';
import { PageHeader } from '../../../shared/components/page-header/page-header';
import type { Order } from '../../../shared/models/order.model';
import { formatOrderDate } from '../order-calculations';
import { OrderService } from '../order.service';

@Component({
  selector: 'app-orders-page',
  imports: [Button, Message, PageHeader, RouterLink, TableModule],
  templateUrl: './orders-page.html',
  styleUrl: './orders-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrdersPage implements OnInit {
  protected readonly i18n = inject(TranslationService);

  private readonly orderService = inject(OrderService);
  private readonly apiError = inject(ApiErrorService);

  protected readonly orders = signal<Order[]>([]);
  protected readonly loading = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly total = computed(() => this.orders().length);

  private loadSequence = 0;

  ngOnInit(): void {
    void this.load();
  }

  protected retry(): void {
    void this.load();
  }

  protected formatDate(order: Order): string {
    return formatOrderDate(order.date);
  }

  private async load(): Promise<void> {
    const sequence = ++this.loadSequence;
    this.loading.set(true);
    this.loadError.set(null);

    try {
      const orders = await this.orderService.getAll();
      if (sequence !== this.loadSequence) {
        return;
      }

      this.orders.set(orders);
    } catch (error) {
      if (sequence !== this.loadSequence) {
        return;
      }

      this.orders.set([]);
      this.loadError.set(this.mapError(error));
    } finally {
      if (sequence === this.loadSequence) {
        this.loading.set(false);
      }
    }
  }

  private mapError(error: unknown): string {
    if (!(error instanceof HttpErrorResponse)) {
      return this.i18n.t('orders.error.load');
    }

    return this.apiError.fromHttpError(error).message;
  }
}
