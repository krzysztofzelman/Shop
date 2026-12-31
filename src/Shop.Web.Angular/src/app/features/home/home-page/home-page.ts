import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonDirective } from 'primeng/button';
import { Card } from 'primeng/card';
import { Tag } from 'primeng/tag';
import { AuthService } from '../../../core/auth/auth.service';
import { TranslationService } from '../../../core/i18n/translation.service';
import { formatDateTime } from '../../../shared/utils/date-format';

@Component({
  selector: 'app-home-page',
  imports: [RouterLink, ButtonDirective, Card, Tag],
  templateUrl: './home-page.html',
  styleUrl: './home-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomePage {
  protected readonly i18n = inject(TranslationService);
  protected readonly auth = inject(AuthService);

  protected readonly sessionExpiresText = computed(() => {
    const expiresAt = this.auth.expiresAt();
    return expiresAt ? formatDateTime(expiresAt, this.i18n.language()) : null;
  });
}
