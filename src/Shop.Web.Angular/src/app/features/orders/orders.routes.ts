import type { Routes } from '@angular/router';

export const ORDERS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./orders-page/orders-page').then((m) => m.OrdersPage),
  },
];
