export interface OrderItem {
  id: number;
  orderId: number;
  productId: number;
  quantity: number;
  price: number;
}

export type OrderItemPayload = Omit<OrderItem, 'id'>;
