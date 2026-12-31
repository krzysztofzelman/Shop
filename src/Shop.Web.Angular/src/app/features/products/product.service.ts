import { HttpClient, type HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { APP_CONFIG } from '../../core/config/app-config';
import { firstValue } from '../../core/http/observable-helpers';
import type { Product, ProductPage, ProductPayload } from '../../shared/models/product.model';

@Injectable({ providedIn: 'root' })
export class ProductService {
  private readonly http = inject(HttpClient);

  async getPaged(page: number, search: string): Promise<ProductPage> {
    const response = await firstValue(
      this.http.get<Product[]>(APP_CONFIG.endpoints.products, {
        params: { page, search },
        observe: 'response',
      }),
    );

    const items = response.body ?? [];
    return { items, total: this.readTotalCount(response, items.length) };
  }

  async getOptions(): Promise<Product[]> {
    const products = await firstValue(this.http.get<Product[]>(APP_CONFIG.endpoints.productOptions));
    return products ?? [];
  }

  async create(payload: ProductPayload): Promise<void> {
    await firstValue(this.http.post<void>(APP_CONFIG.endpoints.products, payload));
  }

  async update(id: number, payload: ProductPayload): Promise<void> {
    await firstValue(this.http.put<void>(`${APP_CONFIG.endpoints.products}/${id}`, payload));
  }

  async delete(id: number): Promise<void> {
    await firstValue(this.http.delete<void>(`${APP_CONFIG.endpoints.products}/${id}`));
  }

  private readTotalCount(response: HttpResponse<Product[]>, fallback: number): number {
    const header = response.headers.get('X-Total-Count');
    if (header === null) {
      return fallback;
    }

    const parsed = Number.parseInt(header, 10);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return fallback;
    }

    return parsed;
  }
}
