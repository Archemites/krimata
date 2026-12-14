import { CurrencyPipe } from '@angular/common';
import { Component, inject, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LedgerService } from '../../services/ledger.service';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CurrencyPipe, RouterLink],
  template: `
    <section class="page-header">
      <div>
        <h1>Visão Geral Financeira</h1>
        <p class="subtitle">
          Consolidado em tempo real de entradas, saídas, centros de custo e anomalias auditadas.
        </p>
      </div>
      <div class="header-actions">
        <button
          type="button"
          class="btn btn-secondary"
          (click)="ledger.loadDashboard()"
          [disabled]="ledger.dashboardLoading()"
        >
          {{ ledger.dashboardLoading() ? 'Atualizando...' : 'Atualizar Dados' }}
        </button>
        <a routerLink="/triage" class="btn btn-primary">+ Nova Triagem IA</a>
      </div>
    </section>

    @if (ledger.dashboardError()) {
      <div class="alert alert-error">
        {{ ledger.dashboardError() }}
      </div>
    }

    <section class="kpi-grid">
      <article class="kpi-card">
        <span class="kpi-label">Entradas (IN)</span>
        <strong class="kpi-value positive">
          {{ ledger.totals().total_in | currency: 'BRL' : 'symbol' : '1.2-2' }}
        </strong>
      </article>

      <article class="kpi-card">
        <span class="kpi-label">Saídas (OUT)</span>
        <strong class="kpi-value negative">
          {{ ledger.totals().total_out | currency: 'BRL' : 'symbol' : '1.2-2' }}
        </strong>
      </article>

      <article class="kpi-card">
        <span class="kpi-label">Saldo Líquido</span>
        <strong
          class="kpi-value"
          [class.positive]="ledger.totals().balance >= 0"
          [class.negative]="ledger.totals().balance < 0"
        >
          {{ ledger.totals().balance | currency: 'BRL' : 'symbol' : '1.2-2' }}
        </strong>
      </article>

      <article class="kpi-card">
        <span class="kpi-label">Anomalias Detectadas</span>
        <strong class="kpi-value warning">{{ ledger.totals().anomaly_count }}</strong>
        <span class="kpi-hint">{{ ledger.totals().transaction_count }} transações registradas</span>
      </article>
    </section>

    <section class="dashboard-split">
      <div class="panel">
        <div class="panel-header">
          <h2>Gastos por Centro de Custo</h2>
        </div>

        @if (ledger.byCostCenter().length === 0) {
          <div class="empty-state">
            Nenhum lançamento salvo ainda. Use a aba <strong>Triagem IA</strong> para importar e
            classificar lançamentos.
          </div>
        } @else {
          <div class="cost-center-list">
            @for (cc of ledger.byCostCenter(); track cc.cost_center) {
              <div class="cc-item">
                <div class="cc-row">
                  <span class="cc-name">{{ cc.cost_center }}</span>
                  <span class="cc-amount">
                    {{ cc.total_out | currency: 'BRL' : 'symbol' : '1.2-2' }}
                    <small>({{ cc.count }})</small>
                  </span>
                </div>
                <div class="cc-bar-track">
                  <div
                    class="cc-bar-fill"
                    [style.width.%]="(cc.total_out / ledger.maxCostCenterOut()) * 100"
                  ></div>
                </div>
              </div>
            }
          </div>
        }
      </div>

      <div class="panel">
        <div class="panel-header">
          <h2>Últimas Transações</h2>
          <a routerLink="/audit" class="link-subtle">Ver histórico completo →</a>
        </div>

        @if (ledger.recentTransactions().length === 0) {
          <div class="empty-state">Nenhuma transação registrada no banco de dados.</div>
        } @else {
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Descrição</th>
                  <th>Centro de Custo</th>
                  <th class="num">Valor</th>
                </tr>
              </thead>
              <tbody>
                @for (tx of ledger.recentTransactions().slice(0, 8); track tx.id) {
                  <tr [class.row-anomaly]="tx.has_anomaly">
                    <td class="mono">{{ tx.occurred_at }}</td>
                    <td>
                      <div class="tx-desc">{{ tx.description }}</div>
                      @if (tx.has_anomaly && tx.anomaly_reason) {
                        <span class="badge-anomaly">⚠ {{ tx.anomaly_reason }}</span>
                      }
                    </td>
                    <td>
                      <span class="pill">{{ tx.cost_center }}</span>
                    </td>
                    <td
                      class="num mono"
                      [class.positive]="tx.transaction_type === 'IN'"
                      [class.negative]="tx.transaction_type === 'OUT'"
                    >
                      {{ tx.transaction_type === 'IN' ? '+' : '-' }}
                      {{ tx.amount | currency: 'BRL' : 'symbol' : '1.2-2' }}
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
  readonly ledger = inject(LedgerService);

  ngOnInit(): void {
    void this.ledger.loadDashboard();
  }
}
