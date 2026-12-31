import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { APP_CONFIG } from '../../core/config/app-config';
import { firstValue } from '../../core/http/observable-helpers';
import type { Order } from '../../shared/models/order.model';
import type { OrderItem, OrderItemPayload } from '../../shared/models/order-item.model';

@Injectable({ providedIn: 'root' })
export class OrderService {
  private readonly http = inject(HttpClient);

  async getAll(): Promise<Order[]> {
    const orders = await firstValue(this.http.get<Order[]>(APP_CONFIG.endpoints.orders));
    return orders ?? [];
  }

  async getById(id: number): Promise<Order> {
    return await firstValue(this.http.get<Order>(`${APP_CONFIG.endpoints.orders}/${id}`));
  }

  async getItems(orderId: number): Promise<OrderItem[]> {
    const items = await firstValue(this.http.get<OrderItem[]>(`${APP_CONFIG.endpoints.orderItems}/${orderId}`));
    return items ?? [];
  }

  async addItem(payload: OrderItemPayload): Promise<void> {
    await firstValue(this.http.post<void>(APP_CONFIG.endpoints.orderItems, payload));
  }
}
