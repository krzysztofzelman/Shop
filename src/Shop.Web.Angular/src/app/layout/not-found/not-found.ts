import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonDirective } from 'primeng/button';
import { TranslationService } from '../../core/i18n/translation.service';

@Component({
  selector: 'app-not-found',
  imports: [RouterLink, ButtonDirective],
  templateUrl: './not-found.html',
  styleUrl: './not-found.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotFound {
  protected readonly i18n = inject(TranslationService);
}
