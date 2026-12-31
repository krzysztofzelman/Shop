import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Button } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Message } from 'primeng/message';
import { Password } from 'primeng/password';
import { AuthService } from '../../../core/auth/auth.service';
import { ApiErrorService } from '../../../core/http/api-error.service';
import { TranslationService } from '../../../core/i18n/translation.service';

@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, Button, InputText, Message, Password],
  templateUrl: './login-page.html',
  styleUrl: './login-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginPage {
  private readonly formBuilder = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly apiError = inject(ApiErrorService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly i18n = inject(TranslationService);

  protected readonly form = this.formBuilder.group({
    login: ['', [Validators.required]],
    password: ['', [Validators.required]],
  });

  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly showLoginRequired = computed(() => {
    const returnUrl = this.safeReturnUrl();
    return returnUrl !== null && returnUrl !== '/';
  });

  protected async submit(): Promise<void> {
    this.errorMessage.set(null);

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.submitting.set(true);
    try {
      const { login, password } = this.form.getRawValue();
      await this.auth.login({ login, password });
      await this.router.navigateByUrl(this.safeReturnUrl() ?? '/products');
    } catch (error) {
      this.errorMessage.set(this.mapLoginError(error));
    } finally {
      this.submitting.set(false);
    }
  }

  private mapLoginError(error: unknown): string {
    if (!(error instanceof HttpErrorResponse)) {
      return this.i18n.t('auth.loginFailed');
    }

    if (error.status === 401) {
      return this.i18n.t('auth.wrongCredentials');
    }

    if (error.status === 400) {
      return this.i18n.t('auth.loginAndPasswordRequired');
    }

    return this.apiError.fromHttpError(error).message;
  }

  private safeReturnUrl(): string | null {
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    if (!returnUrl || !returnUrl.startsWith('/') || returnUrl.startsWith('//')) {
      return null;
    }

    return returnUrl;
  }
}
