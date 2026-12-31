import type { AbstractControl, ValidationErrors } from '@angular/forms';
import { parsePriceInput } from '../../shared/utils/pricing';

export function nonBlankValidator(control: AbstractControl): ValidationErrors | null {
  const value: unknown = control.value;
  if (typeof value !== 'string') {
    return null;
  }

  return value.trim().length === 0 ? { blank: true } : null;
}

export function integerValidator(control: AbstractControl): ValidationErrors | null {
  const value: unknown = control.value;
  if (value === null || value === undefined || value === '') {
    return null;
  }

  return typeof value === 'number' && Number.isInteger(value) ? null : { integer: true };
}

export function priceValidator(control: AbstractControl): ValidationErrors | null {
  const value: unknown = control.value;
  if (typeof value !== 'string' || value.trim().length === 0) {
    return null;
  }

  const parsed = parsePriceInput(value);
  if (parsed === null) {
    return { priceFormat: true };
  }

  return parsed <= 0 ? { pricePositive: true } : null;
}
