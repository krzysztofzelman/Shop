export const APP_CONFIG = {
  apiBaseUrl: '/api',
  endpoints: {
    session: '/api/Session',
    products: '/api/Product',
    productOptions: '/api/Product/options',
    orders: '/api/Order',
    orderItems: '/api/OrderItem',
  },
  storageKeys: {
    language: 'shop.lang',
    theme: 'shop.theme',
  },
  sessionExpiryLeadMs: 5_000,
  toastLifeMs: 5_000,
} as const;
