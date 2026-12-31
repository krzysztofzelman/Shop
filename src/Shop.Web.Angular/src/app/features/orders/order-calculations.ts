import type { OrderItem } from '../../shared/models/order-item.model';
import { roundMoney } from '../../shared/utils/pricing';

export interface GroupedOrderItem {
  productId: number;
  productName: string | null;
  quantity: number;
  price: number;
}

function samePrice(left: number, right: number): boolean {
  return Math.round(left * 100) === Math.round(right * 100);
}

export function groupOrderItems(items: readonly OrderItem[]): GroupedOrderItem[] {
  const grouped: GroupedOrderItem[] = [];
  for (const item of items) {
    const existing = grouped.find(
      (row) => row.productId === item.productId && samePrice(row.price, item.price),
    );
    if (existing) {
      existing.quantity += item.quantity;
    } else {
      grouped.push({
        productId: item.productId,
        productName: item.productName,
        quantity: item.quantity,
        price: item.price,
      });
    }
  }
  return grouped;
}

export function orderTotal(items: readonly Pick<OrderItem, 'quantity' | 'price'>[]): number {
  return roundMoney(items.reduce((sum, item) => sum + item.quantity * item.price, 0));
}

export function orderItemsCount(items: readonly OrderItem[]): number {
  return groupOrderItems(items).length;
}

export function formatOrderDate(value: string): string {
  if (!value) {
    return '';
  }

  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (iso) {
    return `${iso[3]}.${iso[2]}.${iso[1]}`;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}.${month}.${date.getFullYear()}`;
}
