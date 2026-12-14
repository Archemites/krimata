import { CurrencyPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { COST_CENTERS } from '../../models/ledger.models';
import { LedgerService } from '../../services/ledger.service';

@Component({
  selector: 'app-triage',
  standalone: true,
  imports: [CurrencyPipe, FormsModule],
  template: `
    <section class="page-header">
      <div>
        <h1>Triagem & Análise com IA</h1>
        <p class="subtitle">
          Cole extratos, linhas de CSV ou texto livre para classificar, detectar anomalias e revisar
          antes de salvar.
        </p>
      </div>
      <div class="header-actions">
        <button
          type="button"
          class="btn btn-secondary"
          (click)="ledger.fillRealExample()"
          [disabled]="ledger.analyzing() || ledger.savingBatch()"
        >
          Preencher Exemplo Real
        </button>
      </div>
    </section>

    <section class="panel">
      <label for="rawTextInput" class="field-label">Lançamentos Brutos (Texto ou CSV)</label>
      <textarea
        id="rawTextInput"
        class="raw-textarea"
        rows="7"
        placeholder="Ex: 2026-12-11 | AWS Cloud Services | R$ 1.420,50"
        [ngModel]="ledger.rawText()"
        (ngModelChange)="ledger.rawText.set($event)"
        [disabled]="ledger.analyzing()"
      ></textarea>

      <div class="triage-actions">
        <button
          type="button"
          class="btn btn-primary"
          (click)="ledger.analyzeRawText()"
          [disabled]="ledger.analyzing() || ledger.savingBatch()"
        >
          @if (ledger.analyzing()) {
            <span class="spinner"></span> Analisando lançamentos com IA...
          } @else {
            Analisar com IA
          }
        </button>

        @if (ledger.analyzeMeta(); as meta) {
          <span class="meta-chip" [class.meta-fallback]="meta.usedFallback">
            Motor: {{ meta.provider }}
            @if (meta.model) {
              ({{ meta.model }})
            }
          </span>
        }
      </div>

      @if (ledger.analyzeError()) {
        <div class="alert alert-error">{{ ledger.analyzeError() }}</div>
      }

      @if (ledger.analyzeMeta()?.warning) {
        <div class="alert alert-warning">{{ ledger.analyzeMeta()?.warning }}</div>
      }

      @if (ledger.saveMessage()) {
        <div class="alert alert-success">{{ ledger.saveMessage() }}</div>
      }

      @if (ledger.saveError()) {
        <div class="alert alert-error">{{ ledger.saveError() }}</div>
      }
    </section>

    @if (ledger.reviewItems().length > 0) {
      <section class="panel">
        <div class="panel-header">
          <div>
            <h2>Tabela de Revisão ({{ ledger.reviewItems().length }} itens)</h2>
            <p class="subtitle">
              Entradas:
              <strong>{{ ledger.reviewTotalIn() | currency: 'BRL' : 'symbol' : '1.2-2' }}</strong> ·
              Saídas:
              <strong>{{ ledger.reviewTotalOut() | currency: 'BRL' : 'symbol' : '1.2-2' }}</strong> ·
              Anomalias:
              <strong class="warning">{{ ledger.reviewAnomaliesCount() }}</strong>
            </p>
          </div>

          <button
            type="button"
            class="btn btn-primary"
            (click)="ledger.saveReviewedBatch()"
            [disabled]="ledger.savingBatch()"
          >
            {{ ledger.savingBatch() ? 'Salvando no Neon...' : 'Confirmar e Salvar Lote' }}
          </button>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Descrição</th>
                <th>Tipo</th>
                <th>Centro de Custo</th>
                <th class="num">Valor</th>
                <th>Auditoria</th>
                <th>Ação</th>
              </tr>
            </thead>
            <tbody>
              @for (item of ledger.reviewItems(); track item.localId) {
                <tr [class.row-anomaly]="item.has_anomaly">
                  <td class="mono">{{ item.occurred_at }}</td>
                  <td>{{ item.description }}</td>
                  <td>
                    <span
                      class="type-badge"
                      [class.type-in]="item.transaction_type === 'IN'"
                      [class.type-out]="item.transaction_type === 'OUT'"
                    >
                      {{ item.transaction_type }}
                    </span>
                  </td>
                  <td>
                    <select
                      class="select-cc"
                      [ngModel]="item.suggested_cost_center"
                      (ngModelChange)="ledger.updateReviewCostCenter(item.localId, $event)"
                    >
                      @for (cc of costCenters; track cc) {
                        <option [value]="cc">{{ cc }}</option>
                      }
                    </select>
                  </td>
                  <td class="num mono">
                    {{ item.amount | currency: 'BRL' : 'symbol' : '1.2-2' }}
                  </td>
                  <td>
                    @if (item.has_anomaly) {
                      <span class="badge-anomaly">⚠ {{ item.anomaly_reason || 'Anomalia' }}</span>
                    } @else {
                      <span class="badge-ok">OK</span>
                    }
                  </td>
                  <td>
                    <button
                      type="button"
                      class="btn-icon-remove"
                      title="Remover item"
                      (click)="ledger.removeReviewItem(item.localId)"
                    >
                      Remover
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    }
  `,
})
export class TriageComponent {
  readonly ledger = inject(LedgerService);
  readonly costCenters = COST_CENTERS;
}
