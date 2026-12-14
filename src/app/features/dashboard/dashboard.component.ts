import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CostCenter } from '../../core/models/ledger.models';
import { LedgerApiService } from '../../core/services/ledger-api.service';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CurrencyPipe, DecimalPipe, RouterLink],
  template: `
    <section class="page-header">
      <div>
        <h1>Painel Financeiro &amp; Auditoria</h1>
        <p class="subtitle">
          Visão consolidada de entradas, saídas, orçamento por centro de custo e alertas de
          auditoria.
        </p>
      </div>

      <div class="header-actions">
        <button
          type="button"
          class="btn btn-secondary"
          (click)="refresh()"
          [disabled]="api.isLoadingDashboard()"
        >
          @if (api.isLoadingDashboard()) {
            Atualizando...
          } @else {
            Atualizar Dados
          }
        </button>
        <a routerLink="/triage" class="btn btn-primary">+ Nova Triagem IA</a>
      </div>
    </section>

    @if (api.errorMessage()) {
      <div class="alert alert-error" role="alert">{{ api.errorMessage() }}</div>
    }

    <section class="kpi-grid" aria-label="Indicadores financeiros principais">
      <article class="kpi-card">
        <span class="kpi-label">Entradas</span>
        <strong class="kpi-value positive">
          {{ api.summary().totalIn | currency: 'BRL' : 'symbol' : '1.2-2' }}
        </strong>
        <span class="kpi-hint">Receitas aprovadas</span>
      </article>

      <article class="kpi-card">
        <span class="kpi-label">Saídas</span>
        <strong class="kpi-value negative">
          {{ api.summary().totalOut | currency: 'BRL' : 'symbol' : '1.2-2' }}
        </strong>
        <span class="kpi-hint">Despesas operacionais</span>
      </article>

      <article class="kpi-card">
        <span class="kpi-label">Saldo Operacional</span>
        <strong
          class="kpi-value"
          [class.positive]="api.summary().balance >= 0"
          [class.negative]="api.summary().balance < 0"
        >
          {{ api.summary().balance | currency: 'BRL' : 'symbol' : '1.2-2' }}
        </strong>
        <span class="kpi-hint">Entradas menos saídas</span>
      </article>

      <article class="kpi-card" [class.kpi-card-alert]="api.summary().anomalyCount > 0">
        <span class="kpi-label">Alertas de Auditoria</span>
        <strong class="kpi-value" [class.warning]="api.summary().anomalyCount > 0">
          {{ api.summary().anomalyCount }}
        </strong>
        <span class="kpi-hint">Lançamentos com anomalia</span>
      </article>
    </section>

    <section class="panel" aria-label="Consumo por centro de custo">
      <div class="panel-header">
        <div>
          <h2>Orçamento por Centro de Custo</h2>
          <p class="subtitle">Acompanhamento de gasto realizado vs. teto mensal</p>
        </div>
      </div>

      @if (api.availableCostCenters().length === 0) {
        <div class="empty-state">Nenhum centro de custo cadastrado.</div>
      } @else {
        <div class="cost-center-list">
          @for (center of api.availableCostCenters(); track center.id) {
            @let pct = usagePercent(center);
            @let status = budgetStatus(pct);
            <article class="cc-item">
              <div class="cc-row">
                <div class="cc-name-group">
                  <span class="cc-name">{{ center.name }}</span>
                  @if (status === 'over') {
                    <span class="budget-badge budget-over">Acima do orçamento</span>
                  } @else if (status === 'near') {
                    <span class="budget-badge budget-near">Próximo do limite</span>
                  }
                </div>
                <span class="cc-amount">
                  {{ center.spent | currency: 'BRL' : 'symbol' : '1.2-2' }}
                  <small>
                    / {{ center.monthlyBudget | currency: 'BRL' : 'symbol' : '1.2-2' }} ({{
                      pct | number: '1.0-0'
                    }}%)
                  </small>
                </span>
              </div>
              <div class="cc-bar-track" role="progressbar" [attr.aria-valuenow]="pct" aria-valuemin="0" aria-valuemax="100">
                <div
                  class="cc-bar-fill"
                  [class.cc-bar-near]="status === 'near'"
                  [class.cc-bar-over]="status === 'over'"
                  [style.width.%]="clampedPercent(pct)"
                ></div>
              </div>
            </article>
          }
        </div>
      }
    </section>

    <section class="panel" aria-label="Histórico de lançamentos aprovados">
      <div class="panel-header">
        <div>
          <h2>Histórico de Lançamentos Aprovados</h2>
          <p class="subtitle">
            Exibindo {{ filteredTransactions().length }} de
            {{ api.recentTransactions().length }} lançamento(s)
          </p>
        </div>

        <div class="history-filters">
          <label class="filter-field">
            <span class="sr-only">Filtrar por Centro de Custo</span>
            <select
              class="select-cc"
              [value]="selectedCostCenterId()"
              (change)="onCostCenterFilterChange($event)"
              aria-label="Filtrar por Centro de Custo"
            >
              <option value="all">Todos os Centros de Custo</option>
              @for (center of api.availableCostCenters(); track center.id) {
                <option [value]="center.id">{{ center.name }}</option>
              }
            </select>
          </label>

          <label class="toggle-control">
            <input
              type="checkbox"
              class="toggle-checkbox"
              [checked]="onlyAnomalies()"
              (change)="onOnlyAnomaliesToggle($event)"
            />
            <span class="toggle-track" aria-hidden="true"></span>
            <span class="toggle-label">Mostrar apenas anomalias</span>
          </label>
        </div>
      </div>

      @if (filteredTransactions().length === 0) {
        <div class="empty-state">
          @if (api.recentTransactions().length === 0) {
            Nenhum lançamento aprovado encontrado no banco. Use a Triagem IA para importar e aprovar
            lançamentos.
          } @else {
            Nenhum lançamento corresponde aos filtros selecionados.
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
                <th>Auditoria</th>
              </tr>
            </thead>
            <tbody>
              @for (tx of filteredTransactions(); track tx.id) {
                <tr [class.row-anomaly]="tx.hasAnomaly">
                  <td class="mono">{{ tx.occurredAt }}</td>
                  <td>
                    <div class="tx-desc">{{ tx.description }}</div>
                  </td>
                  <td>
                    <span class="pill">{{ tx.costCenterName }}</span>
                  </td>
                  <td>
                    <span
                      class="type-badge"
                      [class.type-in]="tx.transactionType === 'IN'"
                      [class.type-out]="tx.transactionType === 'OUT'"
                    >
                      {{ tx.transactionType }}
                    </span>
                  </td>
                  <td
                    class="num mono"
                    [class.positive]="tx.transactionType === 'IN'"
                    [class.negative]="tx.transactionType === 'OUT'"
                  >
                    {{ tx.transactionType === 'IN' ? '+' : '-' }}
                    {{ tx.amount | currency: 'BRL' : 'symbol' : '1.2-2' }}
                  </td>
                  <td>
                    @if (tx.hasAnomaly) {
                      <span class="badge-anomaly">
                        ⚠ {{ tx.anomalyReason || 'Anomalia detectada' }}
                      </span>
                    } @else {
                      <span class="badge-ok">Regular</span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
})
export class DashboardComponent implements OnInit {
  protected readonly api = inject(LedgerApiService);

  protected readonly selectedCostCenterId = signal<string>('all');
  protected readonly onlyAnomalies = signal<boolean>(false);

  protected readonly filteredTransactions = computed(() => {
    const centerFilter = this.selectedCostCenterId();
    const anomaliesOnly = this.onlyAnomalies();

    return this.api.recentTransactions().filter((tx) => {
      if (anomaliesOnly && !tx.hasAnomaly) {
        return false;
      }
      if (centerFilter !== 'all') {
        const targetId = Number(centerFilter);
        if (tx.costCenterId !== targetId) {
          return false;
        }
      }
      return true;
    });
  });

  ngOnInit(): void {
    void this.api.loadDashboard();
  }

  protected refresh(): void {
    void this.api.loadDashboard();
  }

  protected onCostCenterFilterChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.selectedCostCenterId.set(select.value);
  }

  protected onOnlyAnomaliesToggle(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.onlyAnomalies.set(input.checked);
  }

  protected usagePercent(center: CostCenter): number {
    if (center.monthlyBudget <= 0) {
      return center.spent > 0 ? 100 : 0;
    }
    return (center.spent / center.monthlyBudget) * 100;
  }

  protected clampedPercent(pct: number): number {
    return Math.min(100, Math.max(0, pct));
  }

  protected budgetStatus(pct: number): 'ok' | 'near' | 'over' {
    if (pct >= 100) {
      return 'over';
    }
    if (pct >= 80) {
      return 'near';
    }
    return 'ok';
  }
}
