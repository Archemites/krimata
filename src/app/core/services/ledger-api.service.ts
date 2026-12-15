import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  AnalysisMeta,
  AnalyzeResponseSchema,
  AnalyzeSourceMetadata,
  AnalyzedItem,
  BatchTransactionsResponseSchema,
  CostCenter,
  DEFAULT_COST_CENTERS,
  DashboardResponseSchema,
  DashboardSummary,
  REAL_EXAMPLE_LINES,
  ReviewDraftItem,
  Transaction,
} from '../models/ledger.models';
import { ParsedSpreadsheet } from './spreadsheet-parser.service';

const EMPTY_SUMMARY: DashboardSummary = {
  totalIn: 0,
  totalOut: 0,
  balance: 0,
  anomalyCount: 0,
};

@Injectable({
  providedIn: 'root',
})
export class LedgerApiService {
  private readonly http = inject(HttpClient);

  private readonly _summary = signal<DashboardSummary>(EMPTY_SUMMARY);
  private readonly _costCenters = signal<CostCenter[]>([]);
  private readonly _recentTransactions = signal<Transaction[]>([]);

  private readonly _rawText = signal<string>('');
  private readonly _uploadedSpreadsheet = signal<ParsedSpreadsheet | null>(null);
  private readonly _reviewItems = signal<ReviewDraftItem[]>([]);
  private readonly _analysisMeta = signal<AnalysisMeta | null>(null);

  private readonly _isLoadingDashboard = signal<boolean>(false);
  private readonly _hasLoadedDashboard = signal<boolean>(false);
  private readonly _isAnalyzing = signal<boolean>(false);
  private readonly _isSavingBatch = signal<boolean>(false);
  private readonly _errorMessage = signal<string | null>(null);
  private readonly _successMessage = signal<string | null>(null);

  readonly summary = this._summary.asReadonly();
  readonly costCenters = this._costCenters.asReadonly();
  readonly recentTransactions = this._recentTransactions.asReadonly();

  readonly availableCostCenters = computed<CostCenter[]>(() => {
    const fromDb = this._costCenters();
    return fromDb.length > 0 ? fromDb : DEFAULT_COST_CENTERS;
  });

  readonly rawText = this._rawText.asReadonly();
  readonly uploadedSpreadsheet = this._uploadedSpreadsheet.asReadonly();
  readonly reviewItems = this._reviewItems.asReadonly();
  readonly hasReviewItems = computed(() => this._reviewItems().length > 0);
  readonly reviewAnomalyCount = computed(
    () => this._reviewItems().filter((item) => item.hasAnomaly).length,
  );
  readonly analysisMeta = this._analysisMeta.asReadonly();

  readonly isLoadingDashboard = this._isLoadingDashboard.asReadonly();
  readonly hasLoadedDashboard = this._hasLoadedDashboard.asReadonly();
  readonly isAnalyzing = this._isAnalyzing.asReadonly();
  readonly isSavingBatch = this._isSavingBatch.asReadonly();
  readonly errorMessage = this._errorMessage.asReadonly();
  readonly successMessage = this._successMessage.asReadonly();

  setRawText(value: string): void {
    this._rawText.set(value);
  }

  clearMessages(): void {
    this._errorMessage.set(null);
    this._successMessage.set(null);
  }

  fillRealExample(): void {
    this._rawText.set(REAL_EXAMPLE_LINES);
    this.clearMessages();
  }

  clearRawText(): void {
    this._rawText.set('');
    this.clearMessages();
  }

  setUploadedSpreadsheet(spreadsheet: ParsedSpreadsheet | null): void {
    this._uploadedSpreadsheet.set(spreadsheet);
    this.clearMessages();
  }

  clearUploadedSpreadsheet(): void {
    this._uploadedSpreadsheet.set(null);
    this.clearMessages();
  }

  async ensureDashboardLoaded(): Promise<void> {
    if (!this._hasLoadedDashboard() && !this._isLoadingDashboard()) {
      await this.loadDashboard();
    }
  }

  async loadDashboard(): Promise<void> {
    this._isLoadingDashboard.set(true);
    this._errorMessage.set(null);

    try {
      const response = await firstValueFrom(this.http.get<unknown>('/api/dashboard'));
      const parsed = DashboardResponseSchema.parse(response);
      this._summary.set(parsed.summary);
      this._costCenters.set(parsed.costCenters);
      this._recentTransactions.set(parsed.recentTransactions);
      this._hasLoadedDashboard.set(true);
    } catch (error) {
      this._errorMessage.set(
        this.extractErrorMessage(error, 'Não foi possível carregar os dados do painel.'),
      );
    } finally {
      this._isLoadingDashboard.set(false);
    }
  }

  async analyzeRawText(rawTextOverride?: string): Promise<void> {
    const text = (rawTextOverride ?? this._rawText()).trim();
    if (text.length < 5) {
      this._errorMessage.set('Cole ao menos 5 caracteres de extrato ou texto financeiro.');
      this._successMessage.set(null);
      return;
    }

    if (rawTextOverride !== undefined) {
      this._rawText.set(rawTextOverride);
    }

    await this.executeAnalysis(text);
  }

  async analyzeSpreadsheet(
    serializedText: string,
    source: AnalyzeSourceMetadata,
  ): Promise<void> {
    const text = serializedText.trim();
    if (text.length < 5) {
      this._errorMessage.set(
        'A planilha selecionada não possui dados suficientes para análise com IA.',
      );
      this._successMessage.set(null);
      return;
    }

    await this.executeAnalysis(text, source);
  }

  private async executeAnalysis(
    text: string,
    source?: AnalyzeSourceMetadata,
  ): Promise<void> {
    this._isAnalyzing.set(true);
    this.clearMessages();

    try {
      const payload = source ? { rawText: text, source } : { rawText: text };
      const response = await firstValueFrom(
        this.http.post<unknown>('/api/analyze', payload),
      );
      const parsed = AnalyzeResponseSchema.parse(response);

      const drafts: ReviewDraftItem[] = parsed.items.map((item, index) => ({
        ...item,
        localId: `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`,
      }));

      this._reviewItems.set(drafts);
      this._analysisMeta.set({
        modelUsed: parsed.modelUsed,
        latencyMs: parsed.latencyMs,
        usedFallback: parsed.usedFallback ?? false,
        warning: parsed.warning ?? null,
      });

      if (drafts.length === 0) {
        this._errorMessage.set(
          source
            ? 'Nenhum lançamento financeiro foi identificado na planilha informada.'
            : 'Nenhum lançamento financeiro foi identificado no texto informado.',
        );
      } else {
        this._successMessage.set(
          `${drafts.length} lançamento(s) extraído(s) para conferência pré-lançamento.`,
        );
      }
    } catch (error) {
      this._errorMessage.set(
        this.extractErrorMessage(error, 'Falha ao processar os lançamentos.'),
      );
    } finally {
      this._isAnalyzing.set(false);
    }
  }

  updateReviewItem(
    localId: string,
    patch: Partial<Pick<AnalyzedItem, 'description' | 'amount' | 'suggestedCostCenterId' | 'suggestedCostCenterName' | 'transactionType' | 'occurredAt' | 'hasAnomaly' | 'anomalyReason'>>,
  ): void {
    this._reviewItems.update((items) =>
      items.map((item) => {
        if (item.localId !== localId) {
          return item;
        }
        const updated: ReviewDraftItem = { ...item, ...patch };
        if (patch.suggestedCostCenterId !== undefined && patch.suggestedCostCenterName === undefined) {
          const matchedCenter = this.availableCostCenters().find(
            (center) => center.id === patch.suggestedCostCenterId,
          );
          if (matchedCenter) {
            updated.suggestedCostCenterName = matchedCenter.name;
          }
        }
        return updated;
      }),
    );
  }

  removeReviewItem(localId: string): void {
    this._reviewItems.update((items) => items.filter((item) => item.localId !== localId));
  }

  async approveAndSaveBatch(): Promise<boolean> {
    const items = this._reviewItems();
    if (items.length === 0) {
      return false;
    }

    const invalidItem = items.find(
      (item) => item.description.trim().length === 0 || !Number.isFinite(item.amount) || item.amount <= 0,
    );
    if (invalidItem) {
      this._errorMessage.set(
        'Revise os itens antes de aprovar: descrição obrigatória e valor deve ser maior que zero.',
      );
      this._successMessage.set(null);
      return false;
    }

    this._isSavingBatch.set(true);
    this.clearMessages();

    try {
      const payloadItems: AnalyzedItem[] = items.map(({ localId: _localId, ...rest }) => ({
        ...rest,
        description: rest.description.trim(),
        amount: Number(rest.amount),
      }));

      const response = await firstValueFrom(
        this.http.post<unknown>('/api/transactions/batch', { items: payloadItems }),
      );
      const parsed = BatchTransactionsResponseSchema.parse(response);

      this._reviewItems.set([]);
      this._analysisMeta.set(null);
      this._rawText.set('');
      this._uploadedSpreadsheet.set(null);
      this._successMessage.set(
        `${parsed.insertedCount} lançamento(s) aprovado(s) e salvo(s) no banco com sucesso.`,
      );

      await this.loadDashboard();
      return true;
    } catch (error) {
      this._errorMessage.set(
        this.extractErrorMessage(error, 'Não foi possível salvar o lote de lançamentos.'),
      );
      return false;
    } finally {
      this._isSavingBatch.set(false);
    }
  }

  private extractErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse) {
      const body = error.error as { error?: string; message?: string } | null;
      if (body?.error) {
        return body.error;
      }
      if (body?.message) {
        return body.message;
      }
      if (error.status === 0) {
        return 'Sem conexão com a API (/api). Verifique se o servidor backend está ativo.';
      }
    }
    if (error instanceof Error && error.message) {
      return error.message;
    }
    return fallback;
  }
}
