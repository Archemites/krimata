export const COST_CENTERS = [
  'Infraestrutura & Cloud',
  'Software & SaaS',
  'Operações & Logística',
  'Marketing & Vendas',
  'Pessoal & Benefícios',
  'Impostos & Taxas',
  'Receita de Clientes',
  'Outros',
] as const;

export type TransactionType = 'IN' | 'OUT';

export interface DashboardTotals {
  total_in: number;
  total_out: number;
  balance: number;
  anomaly_count: number;
  transaction_count: number;
}

export interface CostCenterSummary {
  cost_center: string;
  total_out: number;
  total_in: number;
  count: number;
}

export interface TransactionRecord {
  id: number;
  description: string;
  amount: number;
  transaction_type: TransactionType;
  cost_center: string;
  occurred_at: string;
  has_anomaly: boolean;
  anomaly_reason: string | null;
  created_at?: string;
}

export interface AuditLogRecord {
  id: number;
  provider: string;
  model: string | null;
  used_fallback: boolean;
  error_message: string | null;
  items_count: number;
  created_at: string;
}

export interface DashboardResponse {
  totals: DashboardTotals;
  by_cost_center: CostCenterSummary[];
  recent_transactions: TransactionRecord[];
  recent_audit_logs: AuditLogRecord[];
}

export interface AnalyzedTransactionDraft {
  localId: string;
  description: string;
  amount: number;
  transaction_type: TransactionType;
  suggested_cost_center: string;
  occurred_at: string;
  has_anomaly: boolean;
  anomaly_reason: string | null;
}

export interface AnalyzeMeta {
  provider: string;
  model: string | null;
  usedFallback: boolean;
  auditLogId: number | null;
  warning: string | null;
}

export interface AnalyzeResponse {
  items: Array<Omit<AnalyzedTransactionDraft, 'localId'>>;
  meta: AnalyzeMeta;
}

export const REAL_EXAMPLE_LINES = [
  '2026-12-10 | Recebimento Fatura Cliente Acme Corp | +R$ 18.500,00',
  '2026-12-11 | AWS Cloud Services - Produção | R$ 1.420,50',
  '2026-12-11 | Notion Team Plan Mensal | R$ 240,00',
  '2026-12-11 | Notion Team Plan Mensal | R$ 240,00',
  '2026-12-12 | Compra Emergencial Hardware VIP Dubai | R$ 29.800,00',
  '2026-12-13 | Pagamento DAS Simples Nacional | R$ 2.150,00',
].join('\n');
