import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject } from '@angular/core';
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
        <h1 class="page-title">Visão Geral</h1>
        <p class="page-subtitle">
          Posição consolidada de caixa, execução orçamentária por centro de custo e ocorrências.
        </p>
      </div>

      <div class="header-actions">
        <a routerLink="/importacao" class="btn btn-primary">Importar Planilha</a>
      </div>
    </section>

    @if (api.errorMessage()) {
      <div class="banner banner-error" role="alert">{{ api.errorMessage() }}</div>
    }

    <section class="metric-strip" aria-label="Indicadores financeiros consolidados">
      <div class="metric-item">
        <span class="metric-label">Entradas</span>
        <strong class="metric-value positive">
          {{ api.summary().totalIn | currency: 'BRL' : 'symbol' : '1.2-2' }}
        </strong>
        <span class="metric-meta">Receitas contabilizadas</span>
      </div>

      <div class="metric-item">
        <span class="metric-label">Saídas</span>
        <strong class="metric-value negative">
          {{ api.summary().totalOut | currency: 'BRL' : 'symbol' : '1.2-2' }}
        </strong>
        <span class="metric-meta">Despesas operacionais</span>
      </div>

      <div class="metric-item">
        <span class="metric-label">Saldo Operacional</span>
        <strong
          class="metric-value"
          [class.positive]="api.summary().balance >= 0"
          [class.negative]="api.summary().balance < 0"
        >
          {{ api.summary().balance | currency: 'BRL' : 'symbol' : '1.2-2' }}
        </strong>
        <span class="metric-meta">Resultado líquido do período</span>
      </div>

      <div class="metric-item" [class.metric-item-alert]="api.summary().anomalyCount > 0">
        <span class="metric-label">Ocorrências de Auditoria</span>
        <strong class="metric-value" [class.warning-text]="api.summary().anomalyCount > 0">
          {{ api.summary().anomalyCount }}
        </strong>
        @if (api.summary().anomalyCount > 0) {
          <a routerLink="/auditoria" class="metric-link">Revisar ocorrências</a>
        } @else {
          <span class="metric-meta">Nenhuma divergência pendente</span>
        }
      </div>
    </section>

    <section class="split-grid" aria-label="Resumo operacional">
      <div class="split-col split-col-left">
        <div class="section-header">
          <div>
            <h2>Execução Orçamentária</h2>
            <p class="section-subtitle">Realizado vs. teto mensal por centro de custo</p>
          </div>
          <a routerLink="/centros-de-custo" class="link-action">Ver detalhes</a>
        </div>

        @if (api.availableCostCenters().length === 0) {
          <div class="empty-state">Nenhum centro de custo cadastrado.</div>
        } @else {
          <div class="budget-list">
            @for (center of api.availableCostCenters(); track center.id) {
              @let pct = usagePercent(center);
              @let status = budgetStatus(pct);
              <div class="budget-item">
                <div class="budget-row">
                  <div class="budget-name-group">
                    <span class="budget-name">{{ center.name }}</span>
                    @if (status === 'over') {
                      <span class="tag tag-danger">Acima do teto</span>
                    } @else if (status === 'near') {
                      <span class="tag tag-warn">Próximo do limite</span>
                    }
                  </div>
                  <span class="budget-figures">
                    {{ center.spent | currency: 'BRL' : 'symbol' : '1.2-2' }}
                    <small>
                      / {{ center.monthlyBudget | currency: 'BRL' : 'symbol' : '1.2-2' }} ({{
                        pct | number: '1.0-0'
                      }}%)
                    </small>
                  </span>
                </div>
                <div
                  class="progress-track"
                  role="progressbar"
                  [attr.aria-valuenow]="pct"
                  aria-valuemin="0"
                  aria-valuemax="100"
                >
                  <div
                    class="progress-fill"
                    [class.progress-near]="status === 'near'"
                    [class.progress-over]="status === 'over'"
                    [style.--progress]="clampedPercent(pct) / 100"
                    [style.transition-delay.ms]="staggerDelay($index)"
                  ></div>
                </div>
              </div>
            }
          </div>
        }
      </div>

      <div class="split-col split-col-right">
        <div class="section-header">
          <div>
            <h2>Últimos Lançamentos</h2>
            <p class="section-subtitle">Registros contabilizados mais recentes</p>
          </div>
          <a routerLink="/lancamentos" class="link-action">Ver histórico completo</a>
        </div>

        @if (latestTransactions().length === 0) {
          <div class="empty-state">
            Nenhum lançamento contabilizado. Utilize a aba
            <a routerLink="/importacao" class="link-action">Importação</a> para registrar extratos.
          </div>
        } @else {
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Descrição</th>
                  <th>Centro de Custo</th>
                  <th class="num">Valor</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                @for (tx of latestTransactions(); track tx.id) {
                  <tr [class.row-anomaly]="tx.hasAnomaly">
                    <td class="tabular muted-text">{{ tx.occurredAt }}</td>
                    <td>
                      <div class="tx-desc">{{ tx.description }}</div>
                    </td>
                    <td>
                      <span class="tag tag-neutral">{{ tx.costCenterName }}</span>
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
                        <span class="tag tag-warn">Ocorrência</span>
                      } @else {
                        <span class="tag tag-ok">Regular</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </div>
    </section>
  `,
})
export class DashboardComponent implements OnInit {
  protected readonly api = inject(LedgerApiService);

  protected readonly latestTransactions = computed(() =>
    this.api.recentTransactions().slice(0, 6),
  );

  ngOnInit(): void {
    void this.api.ensureDashboardLoaded();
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

  protected staggerDelay(index: number): number {
    return Math.min(index * 35, 175);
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
