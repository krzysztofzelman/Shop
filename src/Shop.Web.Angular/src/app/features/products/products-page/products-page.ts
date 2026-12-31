import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ConfirmationService, MessageService } from 'primeng/api';
import { Button } from 'primeng/button';
import { ConfirmDialog } from 'primeng/confirmdialog';
import { InputText } from 'primeng/inputtext';
import { Message } from 'primeng/message';
import { TableModule, type TablePageEvent } from 'primeng/table';
import { APP_CONFIG } from '../../../core/config/app-config';
import { ApiErrorService } from '../../../core/http/api-error.service';
import { TranslationService } from '../../../core/i18n/translation.service';
import { PageHeader } from '../../../shared/components/page-header/page-header';
import type { Product, ProductPayload } from '../../../shared/models/product.model';
import {
  PRODUCT_PAGE_SIZE,
  formatMoney,
  grossPrice,
  lineTotal,
  pageTotal,
} from '../../../shared/utils/pricing';
import { ProductService } from '../product.service';
import { ProductFormDialog } from '../product-form-dialog/product-form-dialog';

@Component({
  selector: 'app-products-page',
  imports: [Button, ConfirmDialog, FormsModule, InputText, Message, PageHeader, ProductFormDialog, TableModule],
  templateUrl: './products-page.html',
  styleUrl: './products-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductsPage implements OnInit {
  protected readonly i18n = inject(TranslationService);

  private readonly productService = inject(ProductService);
  private readonly apiError = inject(ApiErrorService);
  private readonly messages = inject(MessageService);
  private readonly confirmation = inject(ConfirmationService);

  protected readonly pageSize = PRODUCT_PAGE_SIZE;
  protected readonly products = signal<Product[]>([]);
  protected readonly total = signal(0);
  protected readonly page = signal(1);
  protected readonly searchInput = signal('');
  protected readonly searchTerm = signal('');
  protected readonly loading = signal(false);
  protected readonly loadError = signal<string | null>(null);

  protected readonly dialogVisible = signal(false);
  protected readonly editingProduct = signal<Product | null>(null);
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);

  protected readonly pageSum = computed(() => pageTotal(this.products()));
  protected readonly pageSumText = computed(() => formatMoney(this.pageSum(), this.i18n.language()));
  protected readonly pageReport = computed(() => this.i18n.t('products.pageReport'));

  private loadSequence = 0;

  ngOnInit(): void {
    void this.load();
  }

  protected onSearchInput(event: Event): void {
    this.searchInput.set((event.target as HTMLInputElement).value);
  }

  protected submitSearch(): void {
    this.searchTerm.set(this.searchInput().trim());
    this.page.set(1);
    void this.load();
  }

  protected clearSearch(): void {
    this.searchInput.set('');
    this.searchTerm.set('');
    this.page.set(1);
    void this.load();
  }

  protected retry(): void {
    void this.load();
  }

  protected onPage(event: TablePageEvent): void {
    const nextPage = Math.floor(event.first / this.pageSize) + 1;
    if (nextPage === this.page()) {
      return;
    }

    this.page.set(nextPage);
    void this.load();
  }

  protected openCreate(): void {
    this.editingProduct.set(null);
    this.formError.set(null);
    this.dialogVisible.set(true);
  }

  protected openEdit(product: Product): void {
    this.editingProduct.set(product);
    this.formError.set(null);
    this.dialogVisible.set(true);
  }

  protected setDialogVisible(visible: boolean): void {
    this.dialogVisible.set(visible);
    if (!visible) {
      this.formError.set(null);
    }
  }

  protected async saveProduct(payload: ProductPayload): Promise<void> {
    if (this.saving()) {
      return;
    }

    this.saving.set(true);
    this.formError.set(null);
    const editing = this.editingProduct();

    try {
      if (editing) {
        await this.productService.update(editing.id, payload);
        this.showSuccess('products.updated');
      } else {
        await this.productService.create(payload);
        this.showSuccess('products.created');
      }

      this.dialogVisible.set(false);
      this.editingProduct.set(null);
      await this.load();
    } catch (error) {
      if (editing && error instanceof HttpErrorResponse && error.status === 404) {
        this.dialogVisible.set(false);
        this.editingProduct.set(null);
        this.messages.add({
          severity: 'error',
          summary: this.i18n.t('error.genericTitle'),
          detail: this.i18n.t('error.notFound'),
          life: APP_CONFIG.toastLifeMs,
        });
        await this.load();
      } else {
        this.formError.set(this.mapError(error, 'products.error.save'));
      }
    } finally {
      this.saving.set(false);
    }
  }

  protected confirmDelete(product: Product): void {
    this.confirmation.confirm({
      header: this.i18n.t('products.deleteTitle'),
      message: this.i18n.t('products.deleteMessage', { name: product.name }),
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: this.i18n.t('products.deleteAccept'),
      rejectLabel: this.i18n.t('products.deleteReject'),
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-text',
      accept: () => {
        void this.deleteProduct(product);
      },
    });
  }

  protected money(value: number): string {
    return formatMoney(value, this.i18n.language());
  }

  protected productTotal(product: Product): number {
    return lineTotal(product);
  }

  protected productGross(product: Product): number {
    return grossPrice(product.price);
  }

  private async load(): Promise<void> {
    const sequence = ++this.loadSequence;
    const requestedPage = this.page();
    const requestedSearch = this.searchTerm();

    this.loading.set(true);
    this.loadError.set(null);

    try {
      const result = await this.productService.getPaged(requestedPage, requestedSearch);
      if (sequence !== this.loadSequence) {
        return;
      }

      const totalPages = Math.max(1, Math.ceil(result.total / this.pageSize));
      if (requestedPage > totalPages) {
        this.page.set(totalPages);
        await this.load();
        return;
      }

      this.products.set(result.items);
      this.total.set(result.total);
    } catch (error) {
      if (sequence !== this.loadSequence) {
        return;
      }

      this.products.set([]);
      this.total.set(0);
      this.loadError.set(this.mapError(error, 'products.error.load'));
    } finally {
      if (sequence === this.loadSequence) {
        this.loading.set(false);
      }
    }
  }

  private async deleteProduct(product: Product): Promise<void> {
    try {
      await this.productService.delete(product.id);
      this.showSuccess('products.deleted');
      if (this.products().length === 1 && this.page() > 1) {
        this.page.update((page) => page - 1);
      }
      await this.load();
    } catch (error) {
      this.messages.add({
        severity: 'error',
        summary: this.i18n.t('error.genericTitle'),
        detail: this.mapError(error, 'products.error.delete'),
        life: APP_CONFIG.toastLifeMs,
      });
      if (error instanceof HttpErrorResponse && error.status === 404) {
        await this.load();
      }
    }
  }

  private showSuccess(key: 'products.created' | 'products.updated' | 'products.deleted'): void {
    this.messages.add({
      severity: 'success',
      summary: this.i18n.t('app.name'),
      detail: this.i18n.t(key),
      life: APP_CONFIG.toastLifeMs,
    });
  }

  private mapError(error: unknown, fallbackKey: 'products.error.load' | 'products.error.save' | 'products.error.delete'): string {
    if (!(error instanceof HttpErrorResponse)) {
      return this.i18n.t(fallbackKey);
    }

    if (error.status === 400) {
      const text = typeof error.error === 'string' ? error.error.trim() : '';
      if (/name is required/i.test(text)) {
        return this.i18n.t('products.validation.nameRequired');
      }
      if (/quantity must be greater/i.test(text)) {
        return this.i18n.t('products.validation.quantityPositive');
      }
      if (/price must be greater/i.test(text)) {
        return this.i18n.t('products.validation.pricePositive');
      }
      return this.i18n.t('error.badRequest');
    }

    return this.apiError.fromHttpError(error).message;
  }
}
