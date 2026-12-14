import { Component, inject } from '@angular/core';
import { LedgerApiService } from '../../core/services/ledger-api.service';

@Component({
  selector: 'app-review-table',
  standalone: true,
  template: `
    <section class="panel" aria-label="Mesa de revisão human-in-the-loop">
      <div class="panel-header">
        <div>
          <h2>Mesa de Revisão (Human-in-the-Loop)</h2>
          <p class="subtitle">
            Edite descrições, ajuste valores ou altere o centro de custo antes de gravar no banco.
            @if (api.reviewAnomalyCount() > 0) {
              <strong class="warning">
                {{ api.reviewAnomalyCount() }} alerta(s) de auditoria destacado(s).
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
            Salvando no Banco...
          } @else {
            Aprovar e Salvar no Banco
          }
        </button>
      </div>

      <div class="table-wrap">
        <table class="data-table review-table">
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
              <tr [class.row-anomaly]="item.hasAnomaly">
                <td class="mono">{{ item.occurredAt }}</td>

                <td class="cell-description">
                  <input
                    type="text"
                    class="inline-input inline-input-text"
                    [value]="item.description"
                    (input)="onDescriptionChange(item.localId, $event)"
                    aria-label="Descrição do lançamento"
                  />
                </td>

                <td>
                  <span
                    class="type-badge"
                    [class.type-in]="item.transactionType === 'IN'"
                    [class.type-out]="item.transactionType === 'OUT'"
                  >
                    {{ item.transactionType }}
                  </span>
                </td>

                <td class="num cell-amount">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    class="inline-input inline-input-number mono"
                    [value]="item.amount"
                    (input)="onAmountChange(item.localId, $event)"
                    aria-label="Valor do lançamento"
                  />
                </td>

                <td>
                  <select
                    class="select-cc"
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
                    <span class="badge-anomaly" role="status">
                      <span aria-hidden="true">⚠</span>
                      {{ item.anomalyReason || 'Anomalia detectada pela auditoria' }}
                    </span>
                  } @else {
                    <span class="badge-ok">OK</span>
                  }
                </td>

                <td>
                  <button
                    type="button"
                    class="btn-icon-remove"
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

  protected removeRow(localId: string): void {
    this.api.removeReviewItem(localId);
  }

  protected approveAndSave(): void {
    void this.api.approveAndSaveBatch();
  }
}
