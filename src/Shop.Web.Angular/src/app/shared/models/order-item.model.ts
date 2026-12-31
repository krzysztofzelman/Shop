export interface OrderItem {
  id: number;
  orderId: number;
  productId: number;
  productName: string | null;
  quantity: number;
  price: number;
}

export type OrderItemPayload = Pick<OrderItem, 'orderId' | 'productId' | 'quantity'>;
