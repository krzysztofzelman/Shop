export interface Product {
  id: number;
  name: string;
  quantity: number;
  price: number;
}

export type ProductPayload = Omit<Product, 'id'>;

export interface ProductPage {
  items: Product[];
  total: number;
}
