import { CurrencyPipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { TransactionType } from '../../core/models/ledger.models';
import { LedgerApiService } from '../../core/services/ledger-api.service';

@Component({
  selector: 'app-review-table',
  standalone: true,
  imports: [CurrencyPipe],
  template: `
    <section class="step-block step-block-enter" aria-label="Etapa 2: Conferência pré-lançamento">
      <div class="step-header">
        <div>
          <div class="step-title-row">
            <span class="step-index">02</span>
            <h2>Conferência Pré-Lançamento</h2>
          </div>
          <p class="section-subtitle tabular">
            {{ batchMetrics().count }} item(ns) · Entradas:
            {{ batchMetrics().totalIn | currency: 'BRL' : 'symbol' : '1.2-2' }} · Saídas:
            {{ batchMetrics().totalOut | currency: 'BRL' : 'symbol' : '1.2-2' }}
            @if (batchMetrics().anomalies > 0) {
              ·
              <strong class="warning-text">
                {{ batchMetrics().anomalies }} ocorrência(s) sinalizada(s)
              </strong>
            }
          </p>
        </div>

        <button
          type="button"
          class="btn btn-primary"
          (click)="approveAndSave()"
          [disabled]="api.isSavingBatch() || api.reviewItems().length === 0"
        >
          @if (api.isSavingBatch()) {
            <span class="spinner" aria-hidden="true"></span>
            Contabilizando...
          } @else {
            Aprovar e Contabilizar
          }
        </button>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Data</th>
              <th>Descrição</th>
              <th>Tipo</th>
              <th class="num">Valor (R$)</th>
              <th>Centro de Custo</th>
              <th>Auditoria</th>
              <th>Ação</th>
            </tr>
          </thead>
          <tbody>
            @for (item of api.reviewItems(); track item.localId) {
              <tr
                class="review-row-enter"
                [class.row-anomaly]="item.hasAnomaly"
                [class.row-removing]="isRemoving(item.localId)"
                [style.animation-delay.ms]="rowEnterDelay($index)"
              >
                <td class="tabular muted-text">{{ item.occurredAt }}</td>

                <td class="cell-description">
                  <input
                    type="text"
                    class="inline-input"
                    [value]="item.description"
                    (input)="onDescriptionChange(item.localId, $event)"
                    aria-label="Descrição do lançamento"
                  />
                </td>

                <td>
                  <select
                    class="inline-select"
                    [value]="item.transactionType"
                    (change)="onTypeChange(item.localId, $event)"
                    aria-label="Tipo de lançamento"
                  >
                    <option value="IN">Entrada</option>
                    <option value="OUT">Saída</option>
                  </select>
                </td>

                <td class="num cell-amount">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    class="inline-input inline-input-number"
                    [value]="item.amount"
                    (input)="onAmountChange(item.localId, $event)"
                    aria-label="Valor do lançamento"
                  />
                </td>

                <td>
                  <select
                    class="inline-select"
                    [value]="resolveCenterId(item.suggestedCostCenterId, item.suggestedCostCenterName)"
                    (change)="onCostCenterChange(item.localId, $event)"
                    aria-label="Centro de Custo"
                  >
                    @for (center of api.availableCostCenters(); track center.id) {
                      <option [value]="center.id">{{ center.name }}</option>
                    }
                  </select>
                </td>

                <td>
                  @if (item.hasAnomaly) {
                    <span class="anomaly-cell" role="status">
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.75"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M12 9v4" />
                        <path d="M12 17h.01" />
                        <path
                          d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"
                        />
                      </svg>
                      {{ item.anomalyReason || 'Ocorrência identificada na conferência' }}
                    </span>
                  } @else {
                    <span class="tag tag-ok">Regular</span>
                  }
                </td>

                <td>
                  <button
                    type="button"
                    class="btn btn-danger-outline btn-sm"
                    (click)="removeRow(item.localId)"
                    aria-label="Remover linha"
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
  `,
})
export class ReviewTableComponent {
  protected readonly api = inject(LedgerApiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly removingIds = signal<Set<string>>(new Set());
  private readonly removeTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor() {
    this.destroyRef.onDestroy(() => {
      for (const timer of this.removeTimers.values()) {
        clearTimeout(timer);
      }
      this.removeTimers.clear();
    });
  }

  protected readonly batchMetrics = computed(() => {
    const items = this.api.reviewItems();
    let totalIn = 0;
    let totalOut = 0;
    let anomalies = 0;
    for (const item of items) {
      if (item.transactionType === 'IN') {
        totalIn += item.amount;
      } else {
        totalOut += item.amount;
      }
      if (item.hasAnomaly) {
        anomalies += 1;
      }
    }
    return {
      count: items.length,
      totalIn,
      totalOut,
      anomalies,
    };
  });

  protected resolveCenterId(suggestedId: number | null, suggestedName: string): number {
    const centers = this.api.availableCostCenters();
    if (suggestedId !== null && centers.some((c) => c.id === suggestedId)) {
      return suggestedId;
    }
    const byName = centers.find(
      (c) => c.name.toLowerCase() === suggestedName.trim().toLowerCase(),
    );
    return byName?.id ?? centers[0]?.id ?? 1;
  }

  protected onDescriptionChange(localId: string, event: Event): void {
    const input = event.target as HTMLInputElement;
    this.api.updateReviewItem(localId, { description: input.value });
  }

  protected onTypeChange(localId: string, event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.api.updateReviewItem(localId, {
      transactionType: select.value as TransactionType,
    });
  }

  protected onAmountChange(localId: string, event: Event): void {
    const input = event.target as HTMLInputElement;
    const parsed = Number.parseFloat(input.value);
    if (Number.isFinite(parsed)) {
      this.api.updateReviewItem(localId, { amount: parsed });
    }
  }

  protected onCostCenterChange(localId: string, event: Event): void {
    const select = event.target as HTMLSelectElement;
    const costCenterId = Number(select.value);
    const center = this.api.availableCostCenters().find((c) => c.id === costCenterId);
    if (center) {
      this.api.updateReviewItem(localId, {
        suggestedCostCenterId: center.id,
        suggestedCostCenterName: center.name,
      });
    }
  }

  protected rowEnterDelay(index: number): number {
    return Math.min(index * 30, 210);
  }

  protected isRemoving(localId: string): boolean {
    return this.removingIds().has(localId);
  }

  protected removeRow(localId: string): void {
    if (this.removingIds().has(localId)) {
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      this.api.removeReviewItem(localId);
      return;
    }

    this.removingIds.update((set) => {
      const next = new Set(set);
      next.add(localId);
      return next;
    });

    const timer = setTimeout(() => {
      this.removeTimers.delete(localId);
      this.removingIds.update((set) => {
        const next = new Set(set);
        next.delete(localId);
        return next;
      });
      this.api.removeReviewItem(localId);
    }, 180);

    this.removeTimers.set(localId, timer);
  }

  protected approveAndSave(): void {
    void this.api.approveAndSaveBatch();
  }
}
