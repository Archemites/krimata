import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LedgerApiService } from '../../core/services/ledger-api.service';

@Component({
  selector: 'app-audit',
  standalone: true,
  imports: [CurrencyPipe, DecimalPipe, RouterLink],
  template: `
    <section class="page-header">
      <div>
        <h1 class="page-title">Auditoria &amp; Ocorrências</h1>
        <p class="page-subtitle">
          Registros sinalizados para conferência de duplicidade, descrição genérica ou desvio de
          valor.
        </p>
      </div>

      <div class="header-actions">
        <a routerLink="/lancamentos" class="btn btn-secondary">Ver Todos os Lançamentos</a>
      </div>
    </section>

    @if (api.errorMessage()) {
      <div class="banner banner-error" role="alert">{{ api.errorMessage() }}</div>
    }

    <section class="metric-strip" aria-label="Indicadores de auditoria">
      <div class="metric-item" [class.metric-item-alert]="allAnomalies().length > 0">
        <span class="metric-label">Ocorrências Sinalizadas</span>
        <strong class="metric-value" [class.warning-text]="allAnomalies().length > 0">
          {{ allAnomalies().length }}
        </strong>
        <span class="metric-meta">Registros com apontamento</span>
      </div>

      <div class="metric-item">
        <span class="metric-label">Volume em Revisão</span>
        <strong class="metric-value">
          {{ totalFlaggedAmount() | currency: 'BRL' : 'symbol' : '1.2-2' }}
        </strong>
        <span class="metric-meta">Soma absoluta sinalizada</span>
      </div>

      <div class="metric-item">
        <span class="metric-label">Centros Afetados</span>
        <strong class="metric-value">{{ affectedCentersCount() }}</strong>
        <span class="metric-meta">Áreas com apontamentos</span>
      </div>

      <div class="metric-item">
        <span class="metric-label">Taxa de Ocorrência</span>
        <strong class="metric-value">{{ anomalyRate() | number: '1.1-1' }}%</strong>
        <span class="metric-meta">Sobre os lançamentos contabilizados</span>
      </div>
    </section>

    <section class="toolbar" aria-label="Filtros de auditoria">
      <div class="toolbar-group">
        <label class="sr-only" for="audit-search">Buscar ocorrência</label>
        <input
          id="audit-search"
          type="search"
          class="field-input"
          placeholder="Buscar por descrição ou motivo da divergência..."
          [value]="searchQuery()"
          (input)="onSearchInput($event)"
        />

        <label class="sr-only" for="audit-cc">Filtrar por Centro de Custo</label>
        <select
          id="audit-cc"
          class="field-select"
          [value]="selectedCostCenterId()"
          (change)="onCostCenterChange($event)"
        >
          <option value="all">Todos os Centros de Custo</option>
          @for (center of api.availableCostCenters(); track center.id) {
            <option [value]="center.id">{{ center.name }}</option>
          }
        </select>
      </div>
    </section>

    @if (filteredAnomalies().length === 0) {
      <div class="empty-state">
        @if (allAnomalies().length === 0) {
          Nenhuma ocorrência de auditoria registrada nos lançamentos contabilizados.
        } @else {
          Nenhuma ocorrência corresponde aos filtros selecionados.
        }
      </div>
    } @else {
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Data</th>
              <th>Descrição</th>
              <th>Centro de Custo</th>
              <th>Tipo</th>
              <th class="num">Valor</th>
              <th>Motivo da Divergência</th>
            </tr>
          </thead>
          <tbody>
            @for (tx of filteredAnomalies(); track tx.id) {
              <tr class="row-anomaly">
                <td class="tabular muted-text">{{ tx.occurredAt }}</td>
                <td>
                  <div class="tx-desc">{{ tx.description }}</div>
                </td>
                <td>
                  <span class="tag tag-neutral">{{ tx.costCenterName }}</span>
                </td>
                <td>
                  <span
                    class="tag"
                    [class.tag-in]="tx.transactionType === 'IN'"
                    [class.tag-out]="tx.transactionType === 'OUT'"
                  >
                    {{ tx.transactionType === 'IN' ? 'Entrada' : 'Saída' }}
                  </span>
                </td>
                <td
                  class="num"
                  [class.positive]="tx.transactionType === 'IN'"
                  [class.negative]="tx.transactionType === 'OUT'"
                >
                  {{ tx.transactionType === 'IN' ? '+' : '-' }}
                  {{ tx.amount | currency: 'BRL' : 'symbol' : '1.2-2' }}
                </td>
                <td>
                  <span class="anomaly-cell">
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
                    {{ tx.anomalyReason || 'Ocorrência identificada na conferência' }}
                  </span>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class AuditComponent implements OnInit {
  protected readonly api = inject(LedgerApiService);

  protected readonly searchQuery = signal<string>('');
  protected readonly selectedCostCenterId = signal<string>('all');

  protected readonly allAnomalies = computed(() =>
    this.api.recentTransactions().filter((tx) => tx.hasAnomaly),
  );

  protected readonly filteredAnomalies = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const centerFilter = this.selectedCostCenterId();

    return this.allAnomalies().filter((tx) => {
      if (centerFilter !== 'all' && tx.costCenterId !== Number(centerFilter)) {
        return false;
      }
      if (query.length > 0) {
        const matchesDesc = tx.description.toLowerCase().includes(query);
        const matchesReason = (tx.anomalyReason ?? '').toLowerCase().includes(query);
        if (!matchesDesc && !matchesReason) {
          return false;
        }
      }
      return true;
    });
  });

  protected readonly totalFlaggedAmount = computed(() =>
    this.allAnomalies().reduce((acc, tx) => acc + tx.amount, 0),
  );

  protected readonly affectedCentersCount = computed(() => {
    const names = new Set(this.allAnomalies().map((tx) => tx.costCenterName));
    return names.size;
  });

  protected readonly anomalyRate = computed(() => {
    const total = this.api.recentTransactions().length;
    if (total === 0) {
      return 0;
    }
    return (this.allAnomalies().length / total) * 100;
  });

  ngOnInit(): void {
    void this.api.ensureDashboardLoaded();
  }

  protected onSearchInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.searchQuery.set(input.value);
  }

  protected onCostCenterChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.selectedCostCenterId.set(select.value);
  }
}
