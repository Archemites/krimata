import { Component, OnInit, inject } from '@angular/core';
import { LedgerApiService } from '../../core/services/ledger-api.service';
import { ReviewTableComponent } from '../review-table/review-table.component';

@Component({
  selector: 'app-triage',
  standalone: true,
  imports: [ReviewTableComponent],
  template: `
    <section class="page-header">
      <div>
        <h1 class="page-title">Importação de Lançamentos</h1>
        <p class="page-subtitle">
          Cole linhas de extrato bancário, notas fiscais ou importe um arquivo CSV/TXT para
          classificação e conferência.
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
          <input
            #fileInput
            type="file"
            accept=".csv,.txt"
            class="sr-only"
            (change)="onFileSelected($event)"
          />
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            (click)="fileInput.click()"
            [disabled]="api.isAnalyzing() || api.isSavingBatch()"
          >
            Carregar arquivo (.csv / .txt)
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            (click)="fillExample()"
            [disabled]="api.isAnalyzing() || api.isSavingBatch()"
          >
            Carregar extrato de exemplo
          </button>
          @if (api.rawText().length > 0) {
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              (click)="clearInput()"
              [disabled]="api.isAnalyzing() || api.isSavingBatch()"
            >
              Limpar
            </button>
          }
        </div>
      </div>

      <label class="sr-only" for="raw-ledger-input">
        Conteúdo do extrato bancário ou arquivo CSV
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
          (click)="analyze()"
          [disabled]="api.isAnalyzing() || api.isSavingBatch()"
        >
          @if (api.isAnalyzing()) {
            <span class="spinner" aria-hidden="true"></span>
            Processando lançamentos...
          } @else {
            Processar Lançamentos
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

  ngOnInit(): void {
    void this.api.ensureDashboardLoaded();
  }

  protected onRawTextInput(event: Event): void {
    const textarea = event.target as HTMLTextAreaElement;
    this.api.setRawText(textarea.value);
  }

  protected onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        this.api.setRawText(reader.result);
        this.api.clearMessages();
      }
    };
    reader.readAsText(file);
    input.value = '';
  }

  protected fillExample(): void {
    this.api.fillRealExample();
  }

  protected clearInput(): void {
    this.api.clearRawText();
  }

  protected analyze(): void {
    void this.api.analyzeRawText();
  }
}
