import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { LedgerApiService } from '../../core/services/ledger-api.service';
import {
  ParsedSheet,
  SerializedSheetResult,
  SpreadsheetParserService,
} from '../../core/services/spreadsheet-parser.service';
import { ReviewTableComponent } from '../review-table/review-table.component';

type InputMode = 'spreadsheet' | 'text';

const MAX_PREVIEW_ROWS = 8;

@Component({
  selector: 'app-triage',
  standalone: true,
  imports: [ReviewTableComponent],
  template: `
    <section class="page-header">
      <div>
        <h1 class="page-title">Importação de Lançamentos</h1>
        <p class="page-subtitle">
          Envie uma planilha (.xlsx, .csv, .tsv) ou cole linhas de extrato para classificação
          automática e auditoria com IA.
        </p>
      </div>
    </section>

    <section class="step-block" aria-label="Etapa 1: Entrada de dados">
      <div class="step-header">
        <div class="step-title-row">
          <span class="step-index">01</span>
          <h2>Entrada de Dados</h2>
        </div>

        <div class="header-actions">
          @if (inputMode() === 'spreadsheet') {
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              (click)="downloadSample()"
              [disabled]="isBusy() || isDownloadingSample()"
            >
              @if (isDownloadingSample()) {
                Gerando modelo...
              } @else {
                Baixar modelo (.xlsx)
              }
            </button>

            @if (api.uploadedSpreadsheet()) {
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                (click)="spreadsheetInput.click()"
                [disabled]="isBusy()"
              >
                Trocar arquivo
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                (click)="removeSpreadsheet()"
                [disabled]="isBusy()"
              >
                Remover
              </button>
            }
          } @else {
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              (click)="fillExample()"
              [disabled]="isBusy()"
            >
              Carregar extrato de exemplo
            </button>
            @if (api.rawText().length > 0) {
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                (click)="clearInput()"
                [disabled]="isBusy()"
              >
                Limpar
              </button>
            }
          }
        </div>
      </div>

      <div class="mode-switcher" role="tablist" aria-label="Modo de entrada de dados">
        <button
          type="button"
          role="tab"
          class="mode-tab"
          [class.active]="inputMode() === 'spreadsheet'"
          [attr.aria-selected]="inputMode() === 'spreadsheet'"
          (click)="setInputMode('spreadsheet')"
        >
          Upload de Planilha
        </button>
        <button
          type="button"
          role="tab"
          class="mode-tab"
          [class.active]="inputMode() === 'text'"
          [attr.aria-selected]="inputMode() === 'text'"
          (click)="setInputMode('text')"
        >
          Texto / Extrato Livre
        </button>
      </div>

      <input
        #spreadsheetInput
        type="file"
        accept=".xlsx,.csv,.tsv"
        class="sr-only"
        (change)="onSpreadsheetSelected($event)"
      />

      @if (inputMode() === 'spreadsheet') {
        @if (!api.uploadedSpreadsheet()) {
          <div
            class="upload-dropzone"
            [class.is-dragover]="isDragOver()"
            [class.is-parsing]="isParsingFile()"
            role="button"
            tabindex="0"
            aria-label="Selecionar ou arrastar planilha para análise com IA"
            (click)="onDropzoneClick(spreadsheetInput)"
            (keydown.enter)="onDropzoneClick(spreadsheetInput)"
            (keydown.space)="$event.preventDefault(); onDropzoneClick(spreadsheetInput)"
            (dragover)="onDragOver($event)"
            (dragleave)="onDragLeave($event)"
            (drop)="onDrop($event)"
          >
            <div class="upload-dropzone-icon" aria-hidden="true">
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.75"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
            </div>

            @if (isParsingFile()) {
              <p class="upload-dropzone-title">Lendo estrutura da planilha...</p>
              <p class="upload-dropzone-hint">Extraindo abas, cabeçalhos e colunas</p>
            } @else {
              <p class="upload-dropzone-title">
                Arraste sua planilha aqui ou clique para selecionar
              </p>
              <p class="upload-dropzone-hint">
                Excel (.xlsx), CSV (.csv) e TSV (.tsv) · Máx. 10 MB
              </p>
            }
          </div>
        } @else if (api.uploadedSpreadsheet(); as spreadsheet) {
          <div class="spreadsheet-card">
            <div class="spreadsheet-meta-bar">
              <div class="spreadsheet-file-info">
                <span class="tag tag-neutral">{{ spreadsheet.fileType.toUpperCase() }}</span>
                <strong class="spreadsheet-filename">{{ spreadsheet.fileName }}</strong>
                <span class="muted-text tabular">
                  {{ formatFileSize(spreadsheet.fileSizeBytes) }}
                </span>
              </div>

              <div class="spreadsheet-stats tabular muted-text">
                <span>{{ spreadsheet.sheets.length }} aba(s)</span>
                <span>·</span>
                <span>{{ dataRows().length }} linha(s) de dados</span>
                <span>·</span>
                <span>{{ selectedColumns().length }}/{{ columnHeaders().length }} coluna(s)</span>
              </div>
            </div>

            @if (spreadsheet.sheets.length > 1) {
              <div class="sheet-tabs-bar" role="tablist" aria-label="Abas da planilha">
                @for (sheet of spreadsheet.sheets; track sheet.name; let i = $index) {
                  <button
                    type="button"
                    role="tab"
                    class="sheet-tab"
                    [class.active]="activeSheetIndex() === i"
                    [attr.aria-selected]="activeSheetIndex() === i"
                    (click)="selectSheet(i)"
                  >
                    <span>{{ sheet.name }}</span>
                    <span class="sheet-tab-count">{{ sheet.rawRows.length }}</span>
                  </button>
                }
              </div>
            }

            @if (activeSheet(); as sheet) {
              <div class="spreadsheet-controls">
                <label class="check-row">
                  <input
                    type="checkbox"
                    [checked]="useHeaderRow()"
                    (change)="toggleHeaderRow($event)"
                  />
                  <span>Primeira linha como cabeçalho</span>
                </label>

                <div class="col-chips" role="group" aria-label="Colunas incluídas na análise">
                  @for (header of columnHeaders(); track $index) {
                    @let isSelected = isColumnSelected($index);
                    @let isLastSelected = isSelected && selectedColumns().length === 1;
                    <button
                      type="button"
                      class="col-chip"
                      [class.active]="isSelected"
                      [disabled]="isLastSelected"
                      [attr.aria-pressed]="isSelected"
                      (click)="toggleColumn($index)"
                    >
                      {{ header }}
                    </button>
                  }
                </div>
              </div>

              @if (previewRows().length > 0) {
                <div class="table-wrap">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th class="num">#</th>
                        @for (colIdx of selectedColumns(); track colIdx) {
                          <th>{{ columnHeaders()[colIdx] }}</th>
                        }
                      </tr>
                    </thead>
                    <tbody>
                      @for (row of previewRows(); track $index) {
                        <tr>
                          <td class="num muted-text">{{ $index + 1 }}</td>
                          @for (colIdx of selectedColumns(); track colIdx) {
                            <td>{{ row[colIdx] || '—' }}</td>
                          }
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>

                @if (dataRows().length > previewRows().length) {
                  <p class="preview-table-caption tabular">
                    Exibindo {{ previewRows().length }} de {{ dataRows().length }} linhas da aba
                    "{{ sheet.name }}"
                  </p>
                }
              } @else {
                <div class="empty-state">
                  Nenhuma linha de dados encontrada nesta aba com a configuração atual.
                </div>
              }

              @if (serializedPreview(); as serialized) {
                @if (serialized.truncated) {
                  <div class="banner banner-warning" role="status">
                    Planilha extensa: serão enviadas {{ serialized.includedRows }} de
                    {{ serialized.totalDataRows }} linhas para respeitar o limite de 40.000
                    caracteres por análise.
                  </div>
                }
              }
            }
          </div>
        }

        <div class="step-actions-row">
          <button
            type="button"
            class="btn btn-primary"
            (click)="analyzeSpreadsheet()"
            [disabled]="!canAnalyzeSpreadsheet()"
          >
            @if (api.isAnalyzing()) {
              <span class="spinner" aria-hidden="true"></span>
              Analisando com IA...
            } @else {
              Analisar Planilha com IA
            }
          </button>

          @if (api.analysisMeta(); as meta) {
            <span class="process-note">
              Processado em {{ meta.latencyMs }}ms
              @if (meta.usedFallback) {
                · Modo determinístico
              }
            </span>
          }
        </div>
      } @else {
        <label class="sr-only" for="raw-ledger-input">
          Conteúdo do extrato bancário ou texto financeiro
        </label>
        <textarea
          id="raw-ledger-input"
          class="raw-textarea"
          rows="7"
          placeholder="Ex.: 2026-12-10 | AWS Cloud Services - Fatura Mensal | -R$ 1.450,00"
          [value]="api.rawText()"
          (input)="onRawTextInput($event)"
        ></textarea>

        <div class="step-actions-row">
          <button
            type="button"
            class="btn btn-primary"
            (click)="analyzeText()"
            [disabled]="isBusy()"
          >
            @if (api.isAnalyzing()) {
              <span class="spinner" aria-hidden="true"></span>
              Analisando com IA...
            } @else {
              Analisar com IA
            }
          </button>

          @if (api.analysisMeta(); as meta) {
            <span class="process-note">
              Processado em {{ meta.latencyMs }}ms
              @if (meta.usedFallback) {
                · Modo determinístico
              }
            </span>
          }
        </div>
      }

      @if (parseError()) {
        <div class="banner banner-error" role="alert">{{ parseError() }}</div>
      }

      @if (api.analysisMeta()?.warning) {
        <div class="banner banner-warning" role="status">{{ api.analysisMeta()?.warning }}</div>
      }

      @if (api.errorMessage()) {
        <div class="banner banner-error" role="alert">{{ api.errorMessage() }}</div>
      }

      @if (api.successMessage()) {
        <div class="banner banner-success" role="status">{{ api.successMessage() }}</div>
      }
    </section>

    @if (api.hasReviewItems()) {
      <app-review-table />
    }
  `,
})
export class TriageComponent implements OnInit {
  protected readonly api = inject(LedgerApiService);
  private readonly parser = inject(SpreadsheetParserService);

  protected readonly inputMode = signal<InputMode>('spreadsheet');
  protected readonly isDragOver = signal(false);
  protected readonly isParsingFile = signal(false);
  protected readonly isDownloadingSample = signal(false);
  protected readonly parseError = signal<string | null>(null);

  protected readonly activeSheetIndex = signal(0);
  protected readonly useHeaderRow = signal(true);
  protected readonly selectedColumns = signal<number[]>([]);

  protected readonly isBusy = computed(
    () => this.isParsingFile() || this.api.isAnalyzing() || this.api.isSavingBatch(),
  );

  protected readonly activeSheet = computed<ParsedSheet | null>(() => {
    const spreadsheet = this.api.uploadedSpreadsheet();
    if (!spreadsheet || spreadsheet.sheets.length === 0) {
      return null;
    }
    const idx = this.activeSheetIndex();
    return spreadsheet.sheets[idx] ?? spreadsheet.sheets[0] ?? null;
  });

  protected readonly columnHeaders = computed<string[]>(() => {
    const sheet = this.activeSheet();
    if (!sheet) {
      return [];
    }
    return this.parser.getColumnHeaders(sheet, this.useHeaderRow());
  });

  protected readonly dataRows = computed<string[][]>(() => {
    const sheet = this.activeSheet();
    if (!sheet) {
      return [];
    }
    return this.parser.getDataRows(sheet, this.useHeaderRow());
  });

  protected readonly previewRows = computed<string[][]>(() =>
    this.dataRows().slice(0, MAX_PREVIEW_ROWS),
  );

  protected readonly serializedPreview = computed<SerializedSheetResult | null>(() => {
    const sheet = this.activeSheet();
    if (!sheet) {
      return null;
    }
    return this.parser.serializeSheetForAnalysis(sheet, {
      useHeaderRow: this.useHeaderRow(),
      selectedColumns: this.selectedColumns(),
    });
  });

  protected readonly canAnalyzeSpreadsheet = computed(() => {
    if (this.isBusy() || !this.api.uploadedSpreadsheet()) {
      return false;
    }
    const serialized = this.serializedPreview();
    return Boolean(serialized && serialized.includedRows > 0);
  });

  ngOnInit(): void {
    void this.api.ensureDashboardLoaded();

    const existingSpreadsheet = this.api.uploadedSpreadsheet();
    if (existingSpreadsheet) {
      this.inputMode.set('spreadsheet');
      this.initializeSheetSelection(existingSpreadsheet.sheets[0]);
    } else if (this.api.rawText().length > 0) {
      this.inputMode.set('text');
    }
  }

  protected setInputMode(mode: InputMode): void {
    this.inputMode.set(mode);
    this.parseError.set(null);
    this.api.clearMessages();
  }

  protected onDropzoneClick(fileInput: HTMLInputElement): void {
    if (this.isBusy()) {
      return;
    }
    fileInput.click();
  }

  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
    if (!this.isBusy()) {
      this.isDragOver.set(true);
    }
  }

  protected onDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.isDragOver.set(false);
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDragOver.set(false);
    if (this.isBusy()) {
      return;
    }
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      void this.handleSpreadsheetFile(file);
    }
  }

  protected onSpreadsheetSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) {
      void this.handleSpreadsheetFile(file);
    }
  }

  protected selectSheet(index: number): void {
    const spreadsheet = this.api.uploadedSpreadsheet();
    if (!spreadsheet || !spreadsheet.sheets[index]) {
      return;
    }
    this.activeSheetIndex.set(index);
    this.initializeSheetSelection(spreadsheet.sheets[index]);
  }

  protected toggleHeaderRow(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.useHeaderRow.set(checked);
  }

  protected isColumnSelected(colIndex: number): boolean {
    return this.selectedColumns().includes(colIndex);
  }

  protected toggleColumn(colIndex: number): void {
    const current = this.selectedColumns();
    if (current.includes(colIndex)) {
      if (current.length <= 1) {
        return;
      }
      this.selectedColumns.set(current.filter((idx) => idx !== colIndex));
    } else {
      this.selectedColumns.set([...current, colIndex].sort((a, b) => a - b));
    }
  }

  protected removeSpreadsheet(): void {
    this.api.clearUploadedSpreadsheet();
    this.parseError.set(null);
    this.activeSheetIndex.set(0);
    this.selectedColumns.set([]);
    this.useHeaderRow.set(true);
  }

  protected async downloadSample(): Promise<void> {
    if (this.isDownloadingSample()) {
      return;
    }
    this.isDownloadingSample.set(true);
    this.parseError.set(null);
    try {
      await this.parser.downloadSampleSpreadsheet();
    } catch (error) {
      this.parseError.set(
        error instanceof Error ? error.message : 'Não foi possível gerar a planilha modelo.',
      );
    } finally {
      this.isDownloadingSample.set(false);
    }
  }

  protected analyzeSpreadsheet(): void {
    const spreadsheet = this.api.uploadedSpreadsheet();
    const sheet = this.activeSheet();
    const serialized = this.serializedPreview();
    if (!spreadsheet || !sheet || !serialized || serialized.includedRows === 0) {
      return;
    }
    void this.api.analyzeSpreadsheet(serialized.text, {
      fileName: spreadsheet.fileName,
      sheetName: sheet.name,
      rowCount: serialized.includedRows,
    });
  }

  protected onRawTextInput(event: Event): void {
    const textarea = event.target as HTMLTextAreaElement;
    this.api.setRawText(textarea.value);
  }

  protected fillExample(): void {
    this.api.fillRealExample();
  }

  protected clearInput(): void {
    this.api.clearRawText();
  }

  protected analyzeText(): void {
    void this.api.analyzeRawText();
  }

  protected formatFileSize(bytes: number): string {
    if (bytes < 1024) {
      return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  private async handleSpreadsheetFile(file: File): Promise<void> {
    this.isParsingFile.set(true);
    this.parseError.set(null);
    this.api.clearMessages();

    try {
      const parsed = await this.parser.parseFile(file);
      this.api.setUploadedSpreadsheet(parsed);
      this.activeSheetIndex.set(0);
      this.initializeSheetSelection(parsed.sheets[0]);
    } catch (error) {
      this.parseError.set(
        error instanceof Error ? error.message : 'Não foi possível ler a planilha selecionada.',
      );
    } finally {
      this.isParsingFile.set(false);
    }
  }

  private initializeSheetSelection(sheet: ParsedSheet | undefined): void {
    if (!sheet) {
      this.selectedColumns.set([]);
      return;
    }
    this.useHeaderRow.set(true);
    this.selectedColumns.set(Array.from({ length: sheet.columnCount }, (_, i) => i));
  }
}
