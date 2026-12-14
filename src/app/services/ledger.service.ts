import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  AnalyzedTransactionDraft,
  AnalyzeMeta,
  AnalyzeResponse,
  AuditLogRecord,
  CostCenterSummary,
  DashboardResponse,
  DashboardTotals,
  REAL_EXAMPLE_LINES,
  TransactionRecord,
} from '../models/ledger.models';

@Injectable({ providedIn: 'root' })
export class LedgerService {
  private readonly http = inject(HttpClient);

  // Dashboard & Histórico state
  readonly totals = signal<DashboardTotals>({
    total_in: 0,
    total_out: 0,
    balance: 0,
    anomaly_count: 0,
    transaction_count: 0,
  });
  readonly byCostCenter = signal<CostCenterSummary[]>([]);
  readonly recentTransactions = signal<TransactionRecord[]>([]);
  readonly recentAuditLogs = signal<AuditLogRecord[]>([]);
  readonly dashboardLoading = signal(false);
  readonly dashboardError = signal<string | null>(null);

  // Triagem IA state
  readonly rawText = signal('');
  readonly analyzing = signal(false);
  readonly analyzeError = signal<string | null>(null);
  readonly analyzeMeta = signal<AnalyzeMeta | null>(null);
  readonly reviewItems = signal<AnalyzedTransactionDraft[]>([]);
  readonly savingBatch = signal(false);
  readonly saveMessage = signal<string | null>(null);
  readonly saveError = signal<string | null>(null);

  // Computed helpers
  readonly maxCostCenterOut = computed(() => {
    const list = this.byCostCenter();
    return list.reduce((max, item) => Math.max(max, item.total_out), 0) || 1;
  });

  readonly reviewAnomaliesCount = computed(
    () => this.reviewItems().filter((item) => item.has_anomaly).length,
  );

  readonly reviewTotalOut = computed(() =>
    this.reviewItems()
      .filter((item) => item.transaction_type === 'OUT')
      .reduce((sum, item) => sum + item.amount, 0),
  );

  readonly reviewTotalIn = computed(() =>
    this.reviewItems()
      .filter((item) => item.transaction_type === 'IN')
      .reduce((sum, item) => sum + item.amount, 0),
  );

  async loadDashboard(): Promise<void> {
    this.dashboardLoading.set(true);
    this.dashboardError.set(null);

    try {
      const data = await firstValueFrom(this.http.get<DashboardResponse>('/api/dashboard'));
      this.totals.set(data.totals);
      this.byCostCenter.set(data.by_cost_center);
      this.recentTransactions.set(data.recent_transactions);
      this.recentAuditLogs.set(data.recent_audit_logs ?? []);
    } catch {
      this.dashboardError.set(
        'Não foi possível carregar os dados do painel. Verifique se a API e o banco Neon estão acessíveis.',
      );
    } finally {
      this.dashboardLoading.set(false);
    }
  }

  fillRealExample(): void {
    this.rawText.set(REAL_EXAMPLE_LINES);
    this.analyzeError.set(null);
    this.saveMessage.set(null);
    this.saveError.set(null);
  }

  async analyzeRawText(): Promise<void> {
    const text = this.rawText().trim();
    if (!text) {
      this.analyzeError.set('Cole lançamentos ou clique em "Preencher Exemplo Real" antes de analisar.');
      return;
    }

    this.analyzing.set(true);
    this.analyzeError.set(null);
    this.saveMessage.set(null);
    this.saveError.set(null);

    try {
      const res = await firstValueFrom(
        this.http.post<AnalyzeResponse>('/api/analyze', { rawText: text }),
      );

      this.reviewItems.set(
        res.items.map((item, idx) => ({
          ...item,
          localId: `${Date.now()}-${idx}`,
        })),
      );
      this.analyzeMeta.set(res.meta);
    } catch {
      this.analyzeError.set(
        'Falha ao analisar os lançamentos na API. Tente novamente em instantes ou verifique as variáveis de ambiente.',
      );
    } finally {
      this.analyzing.set(false);
    }
  }

  updateReviewCostCenter(localId: string, costCenter: string): void {
    this.reviewItems.update((items) =>
      items.map((item) =>
        item.localId === localId ? { ...item, suggested_cost_center: costCenter } : item,
      ),
    );
  }

  removeReviewItem(localId: string): void {
    this.reviewItems.update((items) => items.filter((item) => item.localId !== localId));
  }

  async saveReviewedBatch(): Promise<void> {
    const items = this.reviewItems();
    if (items.length === 0) {
      return;
    }

    this.savingBatch.set(true);
    this.saveError.set(null);
    this.saveMessage.set(null);

    try {
      const payload = {
        items: items.map((item) => ({
          description: item.description,
          amount: item.amount,
          transaction_type: item.transaction_type,
          cost_center: item.suggested_cost_center,
          occurred_at: item.occurred_at,
          has_anomaly: item.has_anomaly,
          anomaly_reason: item.anomaly_reason,
        })),
      };

      const res = await firstValueFrom(
        this.http.post<{ insertedCount: number }>('/api/transactions/batch', payload),
      );

      this.reviewItems.set([]);
      this.rawText.set('');
      this.analyzeMeta.set(null);
      this.saveMessage.set(`${res.insertedCount} lançamento(s) salvo(s) no Neon com sucesso.`);
      await this.loadDashboard();
    } catch {
      this.saveError.set(
        'Não foi possível salvar o lote de transações. Verifique a conexão com o banco de dados.',
      );
    } finally {
      this.savingBatch.set(false);
    }
  }
}
