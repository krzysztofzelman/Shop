export const APP_CONFIG = {
  apiBaseUrl: '/api',
  endpoints: {
    session: '/api/Session',
    products: '/api/Product',
  },
  storageKeys: {
    language: 'shop.lang',
    theme: 'shop.theme',
  },
  sessionExpiryLeadMs: 5_000,
  toastLifeMs: 5_000,
} as const;
