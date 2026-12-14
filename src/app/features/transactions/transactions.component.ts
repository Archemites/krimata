import { CurrencyPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { LedgerApiService } from '../../core/services/ledger-api.service';
import { ExportModalComponent } from './export-modal.component';

@Component({
  selector: 'app-transactions',
  standalone: true,
  imports: [CurrencyPipe, RouterLink, ExportModalComponent],
  template: `
    <section class="page-header">
      <div>
        <h1 class="page-title">Lançamentos</h1>
        <p class="page-subtitle">
          Exibindo {{ filteredTransactions().length }} de
          {{ api.recentTransactions().length }} registro(s) contabilizado(s).
        </p>
      </div>

      <div class="header-actions">
        <button
          type="button"
          class="btn btn-secondary"
          (click)="openExportModal()"
          [disabled]="filteredTransactions().length === 0"
        >
          Exportar (Excel / CSV)
        </button>
        <a routerLink="/importacao" class="btn btn-primary">Importar Extrato</a>
      </div>
    </section>

    @if (api.errorMessage()) {
      <div class="banner banner-error" role="alert">{{ api.errorMessage() }}</div>
    }

    <section class="toolbar" aria-label="Filtros de lançamentos">
      <div class="toolbar-group">
        <label class="sr-only" for="tx-search">Buscar por descrição</label>
        <input
          id="tx-search"
          type="search"
          class="field-input"
          placeholder="Buscar por descrição ou motivo..."
          [value]="searchQuery()"
          (input)="onSearchInput($event)"
        />

        <label class="sr-only" for="tx-cost-center">Centro de Custo</label>
        <select
          id="tx-cost-center"
          class="field-select"
          [value]="selectedCostCenterId()"
          (change)="onCostCenterChange($event)"
        >
          <option value="all">Todos os Centros de Custo</option>
          @for (center of api.availableCostCenters(); track center.id) {
            <option [value]="center.id">{{ center.name }}</option>
          }
        </select>

        <label class="sr-only" for="tx-type">Tipo de movimentação</label>
        <select
          id="tx-type"
          class="field-select"
          [value]="selectedType()"
          (change)="onTypeChange($event)"
        >
          <option value="all">Todos os Tipos</option>
          <option value="IN">Entradas</option>
          <option value="OUT">Saídas</option>
        </select>

        <label class="sr-only" for="tx-audit">Situação de auditoria</label>
        <select
          id="tx-audit"
          class="field-select"
          [value]="selectedAudit()"
          (change)="onAuditChange($event)"
        >
          <option value="all">Todas as Situações</option>
          <option value="regular">Regulares</option>
          <option value="anomaly">Com Ocorrência</option>
        </select>
      </div>

      @if (hasActiveFilters()) {
        <button type="button" class="btn btn-ghost btn-sm" (click)="clearFilters()">
          Limpar filtros
        </button>
      }
    </section>

    @if (filteredTransactions().length === 0) {
      <div class="empty-state">
        @if (api.recentTransactions().length === 0) {
          Nenhum lançamento contabilizado até o momento.
        } @else {
          Nenhum lançamento corresponde aos filtros aplicados.
        }
      </div>
    } @else {
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>
                <button type="button" class="sort-btn" (click)="toggleSort('occurredAt')">
                  Data
                  @if (sortField() === 'occurredAt') {
                    <span class="sort-icon" [class.sort-asc]="sortDir() === 'asc'" aria-hidden="true">
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      >
                        <path d="M12 5v14" />
                        <path d="m19 12-7 7-7-7" />
                      </svg>
                    </span>
                  }
                </button>
              </th>
              <th>Descrição</th>
              <th>Centro de Custo</th>
              <th>Tipo</th>
              <th class="num">
                <button type="button" class="sort-btn" (click)="toggleSort('amount')">
                  Valor
                  @if (sortField() === 'amount') {
                    <span class="sort-icon" [class.sort-asc]="sortDir() === 'asc'" aria-hidden="true">
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      >
                        <path d="M12 5v14" />
                        <path d="m19 12-7 7-7-7" />
                      </svg>
                    </span>
                  }
                </button>
              </th>
              <th>Auditoria</th>
            </tr>
          </thead>
          <tbody>
            @for (tx of filteredTransactions(); track tx.id) {
              <tr [class.row-anomaly]="tx.hasAnomaly">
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
                  @if (tx.hasAnomaly) {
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
                      {{ tx.anomalyReason || 'Ocorrência identificada' }}
                    </span>
                  } @else {
                    <span class="tag tag-ok">Regular</span>
                  }
                </td>
              </tr>
            }
          </tbody>
          <tfoot>
            <tr>
              <td colspan="4">
                Totais da seleção ({{ filteredTotals().count }} registro(s)) · Entradas:
                <span class="positive tabular">
                  {{ filteredTotals().totalIn | currency: 'BRL' : 'symbol' : '1.2-2' }}
                </span>
                · Saídas:
                <span class="negative tabular">
                  {{ filteredTotals().totalOut | currency: 'BRL' : 'symbol' : '1.2-2' }}
                </span>
              </td>
              <td
                class="num"
                [class.positive]="filteredTotals().net >= 0"
                [class.negative]="filteredTotals().net < 0"
              >
                {{ filteredTotals().net | currency: 'BRL' : 'symbol' : '1.2-2' }}
              </td>
              <td>Saldo líquido</td>
            </tr>
          </tfoot>
        </table>
      </div>
    }

    @if (isExportModalOpen()) {
      <app-export-modal [transactions]="filteredTransactions()" (closed)="closeExportModal()" />
    }
  `,
})
export class TransactionsComponent implements OnInit {
  protected readonly api = inject(LedgerApiService);
  private readonly route = inject(ActivatedRoute);

  protected readonly searchQuery = signal<string>('');
  protected readonly selectedCostCenterId = signal<string>('all');
  protected readonly selectedType = signal<'all' | 'IN' | 'OUT'>('all');
  protected readonly selectedAudit = signal<'all' | 'regular' | 'anomaly'>('all');
  protected readonly sortField = signal<'occurredAt' | 'amount'>('occurredAt');
  protected readonly sortDir = signal<'desc' | 'asc'>('desc');
  protected readonly isExportModalOpen = signal<boolean>(false);

  protected readonly hasActiveFilters = computed(
    () =>
      this.searchQuery().trim().length > 0 ||
      this.selectedCostCenterId() !== 'all' ||
      this.selectedType() !== 'all' ||
      this.selectedAudit() !== 'all',
  );

  protected readonly filteredTransactions = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const centerFilter = this.selectedCostCenterId();
    const typeFilter = this.selectedType();
    const auditFilter = this.selectedAudit();
    const field = this.sortField();
    const dir = this.sortDir();

    const filtered = this.api.recentTransactions().filter((tx) => {
      if (centerFilter !== 'all' && tx.costCenterId !== Number(centerFilter)) {
        return false;
      }
      if (typeFilter !== 'all' && tx.transactionType !== typeFilter) {
        return false;
      }
      if (auditFilter === 'regular' && tx.hasAnomaly) {
        return false;
      }
      if (auditFilter === 'anomaly' && !tx.hasAnomaly) {
        return false;
      }
      if (query.length > 0) {
        const matchesDesc = tx.description.toLowerCase().includes(query);
        const matchesReason = (tx.anomalyReason ?? '').toLowerCase().includes(query);
        const matchesCenter = tx.costCenterName.toLowerCase().includes(query);
        if (!matchesDesc && !matchesReason && !matchesCenter) {
          return false;
        }
      }
      return true;
    });

    const factor = dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (field === 'amount') {
        return (a.amount - b.amount) * factor;
      }
      return a.occurredAt.localeCompare(b.occurredAt) * factor;
    });
  });

  protected readonly filteredTotals = computed(() => {
    const items = this.filteredTransactions();
    let totalIn = 0;
    let totalOut = 0;
    for (const item of items) {
      if (item.transactionType === 'IN') {
        totalIn += item.amount;
      } else {
        totalOut += item.amount;
      }
    }
    return {
      count: items.length,
      totalIn,
      totalOut,
      net: totalIn - totalOut,
    };
  });

  ngOnInit(): void {
    void this.api.ensureDashboardLoaded();
    const centerParam = this.route.snapshot.queryParamMap.get('centro');
    if (centerParam) {
      this.selectedCostCenterId.set(centerParam);
    }
  }

  protected onSearchInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.searchQuery.set(input.value);
  }

  protected onCostCenterChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.selectedCostCenterId.set(select.value);
  }

  protected onTypeChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.selectedType.set(select.value as 'all' | 'IN' | 'OUT');
  }

  protected onAuditChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.selectedAudit.set(select.value as 'all' | 'regular' | 'anomaly');
  }

  protected clearFilters(): void {
    this.searchQuery.set('');
    this.selectedCostCenterId.set('all');
    this.selectedType.set('all');
    this.selectedAudit.set('all');
  }

  protected toggleSort(field: 'occurredAt' | 'amount'): void {
    if (this.sortField() === field) {
      this.sortDir.update((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      this.sortField.set(field);
      this.sortDir.set('desc');
    }
  }

  protected openExportModal(): void {
    if (this.filteredTransactions().length === 0) {
      return;
    }
    this.isExportModalOpen.set(true);
  }

  protected closeExportModal(): void {
    this.isExportModalOpen.set(false);
  }
}
