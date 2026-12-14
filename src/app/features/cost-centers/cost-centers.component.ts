import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LedgerApiService } from '../../core/services/ledger-api.service';

@Component({
  selector: 'app-cost-centers',
  standalone: true,
  imports: [CurrencyPipe, DecimalPipe, RouterLink],
  template: `
    <section class="page-header">
      <div>
        <h1 class="page-title">Centros de Custo</h1>
        <p class="page-subtitle">
          Acompanhamento de orçamento mensal, realizado e saldo disponível por área.
        </p>
      </div>
    </section>

    @if (api.errorMessage()) {
      <div class="banner banner-error" role="alert">{{ api.errorMessage() }}</div>
    }

    <section class="metric-strip" aria-label="Resumo orçamentário global">
      <div class="metric-item">
        <span class="metric-label">Orçamento Mensal Total</span>
        <strong class="metric-value">
          {{ totals().totalBudget | currency: 'BRL' : 'symbol' : '1.2-2' }}
        </strong>
        <span class="metric-meta">{{ rows().length }} centro(s) ativo(s)</span>
      </div>

      <div class="metric-item">
        <span class="metric-label">Realizado Global</span>
        <strong class="metric-value">
          {{ totals().totalSpent | currency: 'BRL' : 'symbol' : '1.2-2' }}
        </strong>
        <span class="metric-meta">Despesas contabilizadas</span>
      </div>

      <div class="metric-item">
        <span class="metric-label">Saldo Disponível</span>
        <strong
          class="metric-value"
          [class.positive]="totals().totalAvailable >= 0"
          [class.negative]="totals().totalAvailable < 0"
        >
          {{ totals().totalAvailable | currency: 'BRL' : 'symbol' : '1.2-2' }}
        </strong>
        <span class="metric-meta">Diferença sobre o teto mensal</span>
      </div>

      <div class="metric-item" [class.metric-item-alert]="totals().overBudgetCount > 0">
        <span class="metric-label">Execução Global</span>
        <strong class="metric-value" [class.warning-text]="totals().overBudgetCount > 0">
          {{ totals().globalPercent | number: '1.1-1' }}%
        </strong>
        <span class="metric-meta">
          @if (totals().overBudgetCount > 0) {
            {{ totals().overBudgetCount }} centro(s) acima do teto
          } @else {
            Todos os centros dentro do teto
          }
        </span>
      </div>
    </section>

    @if (rows().length === 0) {
      <div class="empty-state">Nenhum centro de custo cadastrado.</div>
    } @else {
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Centro de Custo</th>
              <th class="num">Orçamento Mensal</th>
              <th class="num">Realizado</th>
              <th class="num">Disponível / Excedente</th>
              <th>Execução (%)</th>
              <th class="num">Lançamentos</th>
              <th>Situação</th>
              <th>Ação</th>
            </tr>
          </thead>
          <tbody>
            @for (row of rows(); track row.id) {
              <tr>
                <td>
                  <div class="tx-desc">{{ row.name }}</div>
                </td>
                <td class="num">
                  {{ row.monthlyBudget | currency: 'BRL' : 'symbol' : '1.2-2' }}
                </td>
                <td class="num">
                  {{ row.spent | currency: 'BRL' : 'symbol' : '1.2-2' }}
                </td>
                <td
                  class="num"
                  [class.positive]="row.available >= 0"
                  [class.negative]="row.available < 0"
                >
                  {{ row.available | currency: 'BRL' : 'symbol' : '1.2-2' }}
                </td>
                <td>
                  <div class="exec-cell">
                    <div
                      class="progress-track progress-track-compact"
                      role="progressbar"
                      [attr.aria-valuenow]="row.pct"
                      aria-valuemin="0"
                      aria-valuemax="100"
                    >
                      <div
                        class="progress-fill"
                        [class.progress-near]="row.status === 'near'"
                        [class.progress-over]="row.status === 'over'"
                        [style.--progress]="row.clampedPct / 100"
                        [style.transition-delay.ms]="staggerDelay($index)"
                      ></div>
                    </div>
                    <span class="exec-pct">{{ row.pct | number: '1.0-1' }}%</span>
                  </div>
                </td>
                <td class="num">{{ row.txCount }}</td>
                <td>
                  @if (row.status === 'over') {
                    <span class="tag tag-danger">Acima do orçamento</span>
                  } @else if (row.status === 'near') {
                    <span class="tag tag-warn">Próximo do limite</span>
                  } @else {
                    <span class="tag tag-ok">Normal</span>
                  }
                </td>
                <td>
                  <a
                    routerLink="/lancamentos"
                    [queryParams]="{ centro: row.id }"
                    class="link-action"
                  >
                    Lançamentos
                  </a>
                </td>
              </tr>
            }
          </tbody>
          <tfoot>
            <tr>
              <td>Total Consolidado</td>
              <td class="num">
                {{ totals().totalBudget | currency: 'BRL' : 'symbol' : '1.2-2' }}
              </td>
              <td class="num">
                {{ totals().totalSpent | currency: 'BRL' : 'symbol' : '1.2-2' }}
              </td>
              <td
                class="num"
                [class.positive]="totals().totalAvailable >= 0"
                [class.negative]="totals().totalAvailable < 0"
              >
                {{ totals().totalAvailable | currency: 'BRL' : 'symbol' : '1.2-2' }}
              </td>
              <td class="tabular">{{ totals().globalPercent | number: '1.1-1' }}%</td>
              <td class="num">{{ api.recentTransactions().length }}</td>
              <td colspan="2"></td>
            </tr>
          </tfoot>
        </table>
      </div>
    }
  `,
})
export class CostCentersComponent implements OnInit {
  protected readonly api = inject(LedgerApiService);

  protected readonly rows = computed(() => {
    const txs = this.api.recentTransactions();
    return this.api.availableCostCenters().map((center) => {
      const pct =
        center.monthlyBudget <= 0
          ? center.spent > 0
            ? 100
            : 0
          : (center.spent / center.monthlyBudget) * 100;
      const status: 'ok' | 'near' | 'over' = pct >= 100 ? 'over' : pct >= 80 ? 'near' : 'ok';
      const txCount = txs.filter((tx) => tx.costCenterId === center.id).length;
      return {
        ...center,
        available: center.monthlyBudget - center.spent,
        pct,
        clampedPct: Math.min(100, Math.max(0, pct)),
        status,
        txCount,
      };
    });
  });

  protected readonly totals = computed(() => {
    const items = this.rows();
    const totalBudget = items.reduce((acc, c) => acc + c.monthlyBudget, 0);
    const totalSpent = items.reduce((acc, c) => acc + c.spent, 0);
    const totalAvailable = totalBudget - totalSpent;
    const globalPercent = totalBudget > 0 ? (totalSpent / totalBudget) * 100 : 0;
    const overBudgetCount = items.filter((c) => c.status === 'over').length;
    return {
      totalBudget,
      totalSpent,
      totalAvailable,
      globalPercent,
      overBudgetCount,
    };
  });

  ngOnInit(): void {
    void this.api.ensureDashboardLoaded();
  }

  protected staggerDelay(index: number): number {
    return Math.min(index * 35, 175);
  }
}
