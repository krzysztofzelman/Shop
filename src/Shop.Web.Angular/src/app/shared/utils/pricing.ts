import type { Language } from '../../core/i18n/translation.model';
import type { Product } from '../models/product.model';

export const PRODUCT_PAGE_SIZE = 10;
export const GROSS_TAX_RATE = 1.23;

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function lineTotal(product: Pick<Product, 'quantity' | 'price'>): number {
  return roundMoney(product.quantity * product.price);
}

export function grossPrice(price: number): number {
  return roundMoney(price * GROSS_TAX_RATE);
}

export function pageTotal(products: readonly Product[]): number {
  return roundMoney(products.reduce((sum, product) => sum + product.quantity * product.price, 0));
}

export function formatMoney(value: number, language: Language): string {
  const locale = language === 'pl' ? 'pl-PL' : 'en-US';
  const currency = language === 'pl' ? 'zł' : 'PLN';
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return `${formatted} ${currency}`;
}

export function parsePriceInput(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) {
    return null;
  }

  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}
