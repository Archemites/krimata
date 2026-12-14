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
        <h1>Triagem Inteligente de Lançamentos</h1>
        <p class="subtitle">
          Cole linhas de extrato bancário, notas fiscais ou CSV para categorização automática e
          auditoria com IA.
        </p>
      </div>

      <div class="header-actions">
        <button
          type="button"
          class="btn btn-secondary"
          (click)="fillExample()"
          [disabled]="api.isAnalyzing() || api.isSavingBatch()"
        >
          Preencher Exemplo Real
        </button>
      </div>
    </section>

    <section class="panel" aria-label="Entrada de texto para triagem">
      <label class="field-label" for="raw-ledger-input">
        Extrato, notas fiscais ou linhas CSV
      </label>

      <textarea
        id="raw-ledger-input"
        class="raw-textarea"
        rows="7"
        placeholder="Ex.: 2026-12-10 | AWS Cloud Services - Fatura Mensal | -R$ 1.450,00"
        [value]="api.rawText()"
        (input)="onRawTextInput($event)"
      ></textarea>

      <div class="triage-actions">
        <button
          type="button"
          class="btn btn-primary"
          (click)="analyze()"
          [disabled]="api.isAnalyzing() || api.isSavingBatch()"
        >
          @if (api.isAnalyzing()) {
            <span class="spinner" aria-hidden="true"></span>
            Analisando lançamentos...
          } @else {
            Analisar com IA
          }
        </button>

        @if (api.analysisMeta(); as meta) {
          <span class="meta-chip" [class.meta-fallback]="meta.usedFallback">
            Modelo: {{ meta.modelUsed }} · {{ meta.latencyMs }}ms
            @if (meta.usedFallback) {
              · Fallback determinístico
            }
          </span>
        }
      </div>

      @if (api.analysisMeta()?.warning) {
        <div class="alert alert-warning" role="status">{{ api.analysisMeta()?.warning }}</div>
      }

      @if (api.errorMessage()) {
        <div class="alert alert-error" role="alert">{{ api.errorMessage() }}</div>
      }

      @if (api.successMessage()) {
        <div class="alert alert-success" role="status">{{ api.successMessage() }}</div>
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
    if (this.api.costCenters().length === 0) {
      void this.api.loadDashboard();
    }
  }

  protected onRawTextInput(event: Event): void {
    const textarea = event.target as HTMLTextAreaElement;
    this.api.setRawText(textarea.value);
  }

  protected fillExample(): void {
    this.api.fillRealExample();
  }

  protected analyze(): void {
    void this.api.analyzeRawText();
  }
}
