import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Card } from 'primeng/card';
import { Tag } from 'primeng/tag';
import { TranslationService } from '../../../core/i18n/translation.service';

@Component({
  selector: 'app-feature-placeholder',
  imports: [Card, Tag],
  templateUrl: './feature-placeholder.html',
  styleUrl: './feature-placeholder.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FeaturePlaceholder {
  protected readonly i18n = inject(TranslationService);

  readonly title = input.required<string>();
  readonly text = input.required<string>();
  readonly icon = input('pi pi-clock');
}
