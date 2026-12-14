import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LedgerService } from '../../services/ledger.service';

type AuditFilter = 'ALL' | 'IN' | 'OUT' | 'ANOMALIES';

@Component({
  selector: 'app-audit',
  standalone: true,
  imports: [CurrencyPipe, DatePipe, FormsModule],
  template: `
    <section class="page-header">
      <div>
        <h1>Histórico & Auditoria da IA</h1>
        <p class="subtitle">
          Consulte todas as transações persistidas e os logs de execução da IA em
          <code>ai_audit_logs</code>.
        </p>
      </div>
      <button
        type="button"
        class="btn btn-secondary"
        (click)="ledger.loadDashboard()"
        [disabled]="ledger.dashboardLoading()"
      >
        {{ ledger.dashboardLoading() ? 'Atualizando...' : 'Recarregar' }}
      </button>
    </section>

    <section class="panel">
      <div class="filter-bar">
        <div class="filter-chips">
          <button
            type="button"
            class="chip"
            [class.active]="filter() === 'ALL'"
            (click)="filter.set('ALL')"
          >
            Todas ({{ ledger.recentTransactions().length }})
          </button>
          <button
            type="button"
            class="chip"
            [class.active]="filter() === 'IN'"
            (click)="filter.set('IN')"
          >
            Entradas
          </button>
          <button
            type="button"
            class="chip"
            [class.active]="filter() === 'OUT'"
            (click)="filter.set('OUT')"
          >
            Saídas
          </button>
          <button
            type="button"
            class="chip"
            [class.active]="filter() === 'ANOMALIES'"
            (click)="filter.set('ANOMALIES')"
          >
            Somente Anomalias
          </button>
        </div>

        <input
          type="search"
          class="search-input"
          placeholder="Filtrar por descrição ou centro de custo..."
          [ngModel]="searchTerm()"
          (ngModelChange)="searchTerm.set($event)"
        />
      </div>

      @if (filteredTransactions().length === 0) {
        <div class="empty-state">Nenhuma transação encontrada para os filtros selecionados.</div>
      } @else {
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>ID</th>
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
                <tr [class.row-anomaly]="tx.has_anomaly">
                  <td class="mono">#{{ tx.id }}</td>
                  <td class="mono">{{ tx.occurred_at }}</td>
                  <td>{{ tx.description }}</td>
                  <td>
                    <span class="pill">{{ tx.cost_center }}</span>
                  </td>
                  <td>
                    <span
                      class="type-badge"
                      [class.type-in]="tx.transaction_type === 'IN'"
                      [class.type-out]="tx.transaction_type === 'OUT'"
                    >
                      {{ tx.transaction_type }}
                    </span>
                  </td>
                  <td
                    class="num mono"
                    [class.positive]="tx.transaction_type === 'IN'"
                    [class.negative]="tx.transaction_type === 'OUT'"
                  >
                    {{ tx.transaction_type === 'IN' ? '+' : '-' }}
                    {{ tx.amount | currency: 'BRL' : 'symbol' : '1.2-2' }}
                  </td>
                  <td>
                    @if (tx.has_anomaly) {
                      <span class="badge-anomaly">⚠ {{ tx.anomaly_reason || 'Anomalia' }}</span>
                    } @else {
                      <span class="badge-ok">Normal</span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <section class="panel">
      <div class="panel-header">
        <h2>Logs de Auditoria IA (ai_audit_logs)</h2>
      </div>

      @if (ledger.recentAuditLogs().length === 0) {
        <div class="empty-state">Nenhuma execução de análise registrada ainda.</div>
      } @else {
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Log</th>
                <th>Provedor</th>
                <th>Modelo</th>
                <th>Itens</th>
                <th>Modo</th>
                <th>Data</th>
              </tr>
            </thead>
            <tbody>
              @for (log of ledger.recentAuditLogs(); track log.id) {
                <tr>
                  <td class="mono">#{{ log.id }}</td>
                  <td>{{ log.provider }}</td>
                  <td class="mono">{{ log.model || '-' }}</td>
                  <td class="mono">{{ log.items_count }}</td>
                  <td>
                    @if (log.used_fallback) {
                      <span class="badge-anomaly">Fallback</span>
                    } @else {
                      <span class="badge-ok">IA Estruturada</span>
                    }
                  </td>
                  <td class="mono">{{ log.created_at | date: 'dd/MM/yyyy HH:mm' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
})
export class AuditComponent implements OnInit {
  readonly ledger = inject(LedgerService);
  readonly filter = signal<AuditFilter>('ALL');
  readonly searchTerm = signal('');

  readonly filteredTransactions = computed(() => {
    const mode = this.filter();
    const query = this.searchTerm().trim().toLowerCase();

    return this.ledger.recentTransactions().filter((tx) => {
      if (mode === 'IN' && tx.transaction_type !== 'IN') return false;
      if (mode === 'OUT' && tx.transaction_type !== 'OUT') return false;
      if (mode === 'ANOMALIES' && !tx.has_anomaly) return false;

      if (query) {
        const hay = `${tx.description} ${tx.cost_center} ${tx.anomaly_reason ?? ''}`.toLowerCase();
        return hay.includes(query);
      }
      return true;
    });
  });

  ngOnInit(): void {
    if (this.ledger.recentTransactions().length === 0) {
      void this.ledger.loadDashboard();
    }
  }
}
