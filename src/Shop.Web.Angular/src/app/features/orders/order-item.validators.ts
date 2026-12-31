import type { AbstractControl, ValidationErrors } from '@angular/forms';

export function wholeNumberValidator(control: AbstractControl): ValidationErrors | null {
  const value: unknown = control.value;
  if (value === null || value === undefined || value === '') {
    return null;
  }

  return typeof value === 'number' && Number.isInteger(value) ? null : { wholeNumber: true };
}
