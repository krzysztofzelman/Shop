import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslationService } from '../../../core/i18n/translation.service';
import { FeaturePlaceholder } from '../../../shared/components/feature-placeholder/feature-placeholder';
import { PageHeader } from '../../../shared/components/page-header/page-header';

@Component({
  selector: 'app-products-page',
  imports: [PageHeader, FeaturePlaceholder],
  template: `
    <div class="page">
      <app-page-header icon="pi pi-box" [title]="i18n.t('nav.products')" />
      <app-feature-placeholder
        icon="pi pi-box"
        [title]="i18n.t('products.comingSoonTitle')"
        [text]="i18n.t('products.comingSoonText')"
      />
    </div>
  `,
  styles: `
    .page {
      display: flex;
      flex-direction: column;
      gap: 24px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductsPage {
  protected readonly i18n = inject(TranslationService);
}
