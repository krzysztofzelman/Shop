import type { Routes } from '@angular/router';
import { authGuard, guestGuard } from './core/auth/auth.guard';
import { LoginPage } from './features/auth/login-page/login-page';
import { HomePage } from './features/home/home-page/home-page';
import { NotFound } from './layout/not-found/not-found';
import { Shell } from './layout/shell/shell';

export const routes: Routes = [
  {
    path: '',
    component: Shell,
    children: [
      { path: '', component: HomePage },
      { path: 'login', component: LoginPage, canActivate: [guestGuard] },
      {
        path: 'products',
        canActivate: [authGuard],
        loadChildren: () => import('./features/products/products.routes').then((m) => m.PRODUCTS_ROUTES),
      },
      {
        path: 'orders',
        canActivate: [authGuard],
        loadChildren: () => import('./features/orders/orders.routes').then((m) => m.ORDERS_ROUTES),
      },
      { path: '**', component: NotFound },
    ],
  },
];
