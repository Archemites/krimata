import { CurrencyPipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { Transaction } from '../../core/models/ledger.models';
import {
  DEFAULT_EXPORT_CONFIG,
  EXPORT_COLUMNS,
  EXPORT_THEMES,
  ExportColumnDefinition,
  ExportColumnKey,
  ExportConfig,
  ExportService,
  ExportThemeColor,
} from '../../core/services/export.service';

const MAX_PREVIEW_ROWS = 50;

@Component({
  selector: 'app-export-modal',
  standalone: true,
  imports: [CurrencyPipe],
  template: `
    <div
      class="modal-backdrop"
      [class.closing]="isClosing()"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      (click)="onBackdropClick($event)"
    >
      <div class="modal-dialog">
        <header class="modal-header">
          <div>
            <h2 id="export-modal-title" class="modal-title">Exportar Lançamentos</h2>
            <p class="modal-subtitle tabular">
              {{ transactions().length }} lançamento(s) filtrado(s) pronto(s) para exportação
            </p>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            (click)="close()"
            aria-label="Fechar modal de exportação"
          >
            ✕
          </button>
        </header>

        <div class="modal-body">
          <aside class="config-sidebar" aria-label="Configurações de exportação">
            <div class="config-group">
              <span class="config-label">Cor do Tema (Cabeçalho)</span>
              <div class="theme-options" role="group" aria-label="Cor do tema">
                @for (theme of themeList; track theme.id) {
                  <button
                    type="button"
                    class="theme-btn"
                    [class.active]="themeColor() === theme.id"
                    [attr.aria-pressed]="themeColor() === theme.id"
                    (click)="setThemeColor(theme.id)"
                  >
                    <span class="theme-swatch" [style.background]="theme.headerBgHex"></span>
                    <span>{{ theme.label }}</span>
                  </button>
                }
              </div>
            </div>

            <div class="config-group">
              <span class="config-label">Opções da Planilha</span>

              <label class="check-row">
                <input
                  type="checkbox"
                  [checked]="highlightAnomalies()"
                  (change)="toggleHighlightAnomalies($event)"
                />
                <span>Destacar anomalias</span>
              </label>

              <label class="check-row">
                <input
                  type="checkbox"
                  [checked]="groupByCostCenter()"
                  (change)="toggleGroupByCostCenter($event)"
                />
                <span>Agrupar por centro de custo</span>
              </label>

              <label class="check-row">
                <input
                  type="checkbox"
                  [checked]="includeTotals()"
                  (change)="toggleIncludeTotals($event)"
                />
                <span>Incluir linha de totais</span>
              </label>
            </div>

            <div class="config-group">
              <div class="config-group-head">
                <span class="config-label">Colunas Visíveis</span>
                @if (visibleColumns().length < allColumns.length) {
                  <button type="button" class="link-btn" (click)="selectAllColumns()">Todas</button>
                }
              </div>

              @for (col of allColumns; track col.key) {
                @let checked = isColumnVisible(col.key);
                @let isLastSelected = checked && visibleColumns().length === 1;
                <label class="check-row" [class.disabled]="isLastSelected">
                  <input
                    type="checkbox"
                    [checked]="checked"
                    [disabled]="isLastSelected"
                    (change)="toggleColumn(col.key, $event)"
                  />
                  <span>{{ col.label }}</span>
                </label>
              }
            </div>
          </aside>

          <section class="preview-area" aria-label="Pré-visualização da planilha">
            <div class="preview-topbar">
              <span class="mono">{{ previewFilename() }}</span>
              <span class="tabular">
                {{ previewSheets().length }} aba(s) · {{ selectedColumnDefs().length }} coluna(s)
              </span>
            </div>

            <div class="sheet-scroll">
              <table
                class="sheet-table"
                [class.sheet-slide-forward]="sheetSlideDir() === 'forward'"
                [class.sheet-slide-backward]="sheetSlideDir() === 'backward'"
              >
                <thead>
                  <tr class="col-letters">
                    <th aria-hidden="true"></th>
                    @for (col of selectedColumnDefs(); track col.key; let colIdx = $index) {
                      <th>{{ columnLetter(colIdx + 1) }}</th>
                    }
                  </tr>
                  <tr class="sheet-header-row">
                    <th class="row-num">1</th>
                    @for (col of selectedColumnDefs(); track col.key) {
                      <th
                        [class]="'align-' + col.align"
                        [style.background]="activeTheme().headerBgHex"
                      >
                        {{ col.label }}
                      </th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (tx of previewRows(); track tx.id; let rowIdx = $index) {
                    <tr [class.sheet-row-anomaly]="highlightAnomalies() && tx.hasAnomaly">
                      <td class="row-num">{{ rowIdx + 2 }}</td>
                      @for (col of selectedColumnDefs(); track col.key) {
                        <td [class]="'align-' + col.align">
                          @switch (col.key) {
                            @case ('occurredAt') {
                              <span class="tabular">{{ tx.occurredAt }}</span>
                            }
                            @case ('description') {
                              <span>{{ tx.description }}</span>
                            }
                            @case ('costCenterName') {
                              <span>{{ tx.costCenterName }}</span>
                            }
                            @case ('transactionType') {
                              <span>{{ tx.transactionType === 'IN' ? 'Entrada' : 'Saída' }}</span>
                            }
                            @case ('amount') {
                              <span
                                class="tabular"
                                [class.positive]="tx.transactionType === 'IN'"
                                [class.negative]="tx.transactionType === 'OUT'"
                              >
                                {{ signedAmount(tx) | currency: 'BRL' : 'symbol' : '1.2-2' }}
                              </span>
                            }
                            @case ('auditStatus') {
                              <span
                                [class.anomaly-text]="highlightAnomalies() && tx.hasAnomaly"
                              >
                                {{ tx.hasAnomaly ? 'Ocorrência' : 'Regular' }}
                              </span>
                            }
                            @case ('anomalyReason') {
                              <span
                                [class.anomaly-text]="highlightAnomalies() && tx.hasAnomaly"
                              >
                                {{ tx.anomalyReason ?? '—' }}
                              </span>
                            }
                          }
                        </td>
                      }
                    </tr>
                  }
                </tbody>
                @if (includeTotals() && currentSheet().transactions.length > 0) {
                  <tfoot>
                    <tr class="sheet-total-row">
                      <td class="row-num">{{ currentSheet().transactions.length + 2 }}</td>
                      @for (col of selectedColumnDefs(); track col.key; let colIdx = $index) {
                        <td
                          [class]="'align-' + col.align"
                          [style.background]="activeTheme().accentSoftHex"
                          [style.border-top-color]="activeTheme().headerBgHex"
                        >
                          @if (col.key === 'amount') {
                            <span
                              class="tabular"
                              [class.positive]="currentSheet().netTotal >= 0"
                              [class.negative]="currentSheet().netTotal < 0"
                            >
                              {{
                                currentSheet().netTotal | currency: 'BRL' : 'symbol' : '1.2-2'
                              }}
                            </span>
                            @if (sumFormulaPreview(); as formula) {
                              <span class="formula-pill">{{ formula }}</span>
                            }
                          } @else if (colIdx === firstNonAmountColIndex()) {
                            <span>Total</span>
                          }
                        </td>
                      }
                    </tr>
                  </tfoot>
                }
              </table>

              @if (hiddenRowsCount() > 0) {
                <p class="trunc-note">
                  Pré-visualização limitada aos primeiros {{ maxPreviewRows }} registros de
                  {{ currentSheet().transactions.length }}. O arquivo exportado conterá todos os
                  registros.
                </p>
              }
            </div>

            <div class="sheet-tabs-bar" role="tablist" aria-label="Abas da planilha">
              @for (sheet of previewSheets(); track sheet.name; let idx = $index) {
                <button
                  type="button"
                  role="tab"
                  class="sheet-tab"
                  [class.active]="safeActiveSheetIndex() === idx"
                  [attr.aria-selected]="safeActiveSheetIndex() === idx"
                  (click)="selectSheet(idx)"
                >
                  <span>{{ sheet.name }}</span>
                  <span class="sheet-tab-count">({{ sheet.transactions.length }})</span>
                </button>
              }
            </div>
          </section>
        </div>

        <footer class="modal-footer">
          <div>
            @if (exportError()) {
              <span class="negative footer-note" role="alert">{{ exportError() }}</span>
            } @else {
              <span class="footer-note">
                Geração 100% client-side · CSV com BOM UTF-8 · Excel (.xlsx) com fórmulas
              </span>
            }
          </div>

          <div class="footer-actions">
            <button type="button" class="btn btn-ghost" (click)="close()">Cancelar</button>
            <button
              type="button"
              class="btn btn-secondary"
              [disabled]="transactions().length === 0 || isExportingXlsx()"
              (click)="downloadCsv()"
            >
              Baixar .csv
            </button>
            <button
              type="button"
              class="btn btn-primary"
              [disabled]="transactions().length === 0 || isExportingXlsx()"
              (click)="downloadXlsx()"
            >
              @if (isExportingXlsx()) {
                <span class="spinner" aria-hidden="true"></span>
                Gerando .xlsx...
              } @else {
                Baixar .xlsx
              }
            </button>
          </div>
        </footer>
      </div>
    </div>
  `,
  styleUrl: './export-modal.component.css',
  host: {
    '(document:keydown.escape)': 'close()',
  },
})
export class ExportModalComponent {
  private readonly exportService = inject(ExportService);
  private readonly destroyRef = inject(DestroyRef);

  readonly transactions = input.required<Transaction[]>();
  readonly closed = output<void>();

  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  private sheetSlideTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.closeTimer !== null) {
        clearTimeout(this.closeTimer);
      }
      if (this.sheetSlideTimer !== null) {
        clearTimeout(this.sheetSlideTimer);
      }
    });
  }

  protected readonly allColumns = EXPORT_COLUMNS;
  protected readonly themeList = Object.values(EXPORT_THEMES);
  protected readonly maxPreviewRows = MAX_PREVIEW_ROWS;

  protected readonly themeColor = signal<ExportThemeColor>(DEFAULT_EXPORT_CONFIG.themeColor);
  protected readonly highlightAnomalies = signal<boolean>(
    DEFAULT_EXPORT_CONFIG.highlightAnomalies,
  );
  protected readonly groupByCostCenter = signal<boolean>(
    DEFAULT_EXPORT_CONFIG.groupByCostCenter,
  );
  protected readonly includeTotals = signal<boolean>(DEFAULT_EXPORT_CONFIG.includeTotals);
  protected readonly visibleColumns = signal<ExportColumnKey[]>([
    ...DEFAULT_EXPORT_CONFIG.visibleColumns,
  ]);
  protected readonly activeSheetIndex = signal<number>(0);
  protected readonly isExportingXlsx = signal<boolean>(false);
  protected readonly exportError = signal<string | null>(null);
  protected readonly isClosing = signal<boolean>(false);
  protected readonly sheetSlideDir = signal<'forward' | 'backward' | null>(null);

  protected readonly exportConfig = computed<ExportConfig>(() => ({
    themeColor: this.themeColor(),
    highlightAnomalies: this.highlightAnomalies(),
    groupByCostCenter: this.groupByCostCenter(),
    includeTotals: this.includeTotals(),
    visibleColumns: this.visibleColumns(),
  }));

  protected readonly activeTheme = computed(() => EXPORT_THEMES[this.themeColor()]);

  protected readonly selectedColumnDefs = computed<ExportColumnDefinition[]>(() =>
    this.exportService.resolveColumns(this.visibleColumns()),
  );

  protected readonly firstNonAmountColIndex = computed(() =>
    this.selectedColumnDefs().findIndex((col) => col.key !== 'amount'),
  );

  protected readonly previewSheets = computed(() =>
    this.exportService.buildExportSheets(this.transactions(), this.exportConfig()),
  );

  protected readonly safeActiveSheetIndex = computed(() => {
    const sheets = this.previewSheets();
    const idx = this.activeSheetIndex();
    return idx >= 0 && idx < sheets.length ? idx : 0;
  });

  protected readonly currentSheet = computed(() => {
    const sheets = this.previewSheets();
    return sheets[this.safeActiveSheetIndex()] ?? sheets[0];
  });

  protected readonly previewRows = computed(() =>
    this.currentSheet().transactions.slice(0, MAX_PREVIEW_ROWS),
  );

  protected readonly hiddenRowsCount = computed(() =>
    Math.max(0, this.currentSheet().transactions.length - MAX_PREVIEW_ROWS),
  );

  protected readonly sumFormulaPreview = computed(() => {
    const cols = this.selectedColumnDefs();
    const amountIdx = cols.findIndex((c) => c.key === 'amount');
    const rowCount = this.currentSheet().transactions.length;
    if (amountIdx === -1 || rowCount === 0) {
      return null;
    }
    const letter = this.exportService.columnNumberToLetter(amountIdx + 1);
    return `=SUM(${letter}2:${letter}${rowCount + 1})`;
  });

  protected readonly previewFilename = computed(
    () => `krimata-lancamentos-${new Date().toISOString().slice(0, 10)}.xlsx`,
  );

  protected setThemeColor(color: ExportThemeColor): void {
    this.themeColor.set(color);
  }

  protected toggleHighlightAnomalies(event: Event): void {
    this.highlightAnomalies.set((event.target as HTMLInputElement).checked);
  }

  protected toggleGroupByCostCenter(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.groupByCostCenter.set(checked);
    if (!checked) {
      this.activeSheetIndex.set(0);
    }
  }

  protected toggleIncludeTotals(event: Event): void {
    this.includeTotals.set((event.target as HTMLInputElement).checked);
  }

  protected isColumnVisible(key: ExportColumnKey): boolean {
    return this.visibleColumns().includes(key);
  }

  protected toggleColumn(key: ExportColumnKey, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    const current = this.visibleColumns();
    if (!checked && current.length <= 1) {
      return;
    }
    if (checked) {
      if (!current.includes(key)) {
        this.visibleColumns.set([...current, key]);
      }
    } else {
      this.visibleColumns.set(current.filter((k) => k !== key));
    }
  }

  protected selectAllColumns(): void {
    this.visibleColumns.set(EXPORT_COLUMNS.map((c) => c.key));
  }

  protected selectSheet(index: number): void {
    const current = this.safeActiveSheetIndex();
    if (index === current) {
      return;
    }

    const dir: 'forward' | 'backward' = index > current ? 'forward' : 'backward';
    if (this.sheetSlideTimer !== null) {
      clearTimeout(this.sheetSlideTimer);
    }

    this.sheetSlideDir.set(null);
    this.activeSheetIndex.set(index);

    const applySlide = () => {
      this.sheetSlideDir.set(dir);
      this.sheetSlideTimer = setTimeout(() => {
        this.sheetSlideDir.set(null);
        this.sheetSlideTimer = null;
      }, 200);
    };

    if (typeof requestAnimationFrame !== 'undefined') {
      requestAnimationFrame(applySlide);
    } else {
      applySlide();
    }
  }

  protected columnLetter(colNumber: number): string {
    return this.exportService.columnNumberToLetter(colNumber);
  }

  protected signedAmount(tx: Transaction): number {
    return this.exportService.getSignedAmount(tx);
  }

  protected onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.close();
    }
  }

  protected close(): void {
    if (this.isClosing()) {
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      this.closed.emit();
      return;
    }

    this.isClosing.set(true);
    this.closeTimer = setTimeout(() => {
      this.closeTimer = null;
      this.closed.emit();
    }, 180);
  }

  protected downloadCsv(): void {
    this.exportError.set(null);
    this.exportService.exportToCsv(this.transactions(), this.exportConfig());
  }

  protected async downloadXlsx(): Promise<void> {
    if (this.isExportingXlsx()) {
      return;
    }
    this.exportError.set(null);
    this.isExportingXlsx.set(true);
    try {
      await this.exportService.exportToXlsx(this.transactions(), this.exportConfig());
    } catch {
      this.exportError.set('Erro ao gerar o arquivo Excel (.xlsx). Tente novamente.');
    } finally {
      this.isExportingXlsx.set(false);
    }
  }
}
