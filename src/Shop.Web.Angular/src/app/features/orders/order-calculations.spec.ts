import type { OrderItem } from '../../shared/models/order-item.model';
import {
  formatOrderDate,
  groupOrderItems,
  orderItemsCount,
  orderTotal,
} from './order-calculations';

const items: OrderItem[] = [
  { id: 1, orderId: 5, productId: 1, productName: 'Widget', quantity: 2, price: 10 },
  { id: 2, orderId: 5, productId: 1, productName: 'Widget', quantity: 1, price: 10 },
  { id: 3, orderId: 5, productId: 1, productName: 'Widget', quantity: 4, price: 12.5 },
  { id: 4, orderId: 5, productId: 2, productName: null, quantity: 1, price: 4.25 },
];

describe('order calculations', () => {
  it('groups items with the same product and price while preserving historical price rows', () => {
    const grouped = groupOrderItems(items);

    expect(grouped).toEqual([
      { productId: 1, productName: 'Widget', quantity: 3, price: 10 },
      { productId: 1, productName: 'Widget', quantity: 4, price: 12.5 },
      { productId: 2, productName: null, quantity: 1, price: 4.25 },
    ]);
    expect(orderItemsCount(items)).toBe(3);
  });

  it('sums the whole order with two-decimal rounding', () => {
    expect(orderTotal(items)).toBe(84.25);
    expect(orderTotal([])).toBe(0);
  });

  it('formats order dates as dd.MM.yyyy', () => {
    expect(formatOrderDate('2026-12-30T10:15:00')).toBe('30.12.2026');
    expect(formatOrderDate('2026-01-05 08:00:00')).toBe('05.01.2026');
    expect(formatOrderDate('not-a-date')).toBe('not-a-date');
    expect(formatOrderDate('')).toBe('');
  });
});
