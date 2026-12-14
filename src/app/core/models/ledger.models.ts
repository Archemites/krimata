import { z } from 'zod';

export const TransactionTypeSchema = z.enum(['IN', 'OUT']);

export const AnalyzedItemSchema = z.object({
  description: z.string().min(1),
  amount: z.number().positive(),
  transactionType: TransactionTypeSchema,
  suggestedCostCenterId: z.number().int().nullable(),
  suggestedCostCenterName: z.string(),
  occurredAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  hasAnomaly: z.boolean(),
  anomalyReason: z.string().nullable(),
});

export const AnalyzeResponseSchema = z.object({
  items: z.array(AnalyzedItemSchema),
  modelUsed: z.string(),
  latencyMs: z.number(),
  usedFallback: z.boolean().optional(),
  warning: z.string().nullable().optional(),
});

export const DashboardSummarySchema = z.object({
  totalIn: z.number(),
  totalOut: z.number(),
  balance: z.number(),
  anomalyCount: z.number().int(),
});

export const CostCenterSchema = z.object({
  id: z.number().int(),
  name: z.string().min(1),
  monthlyBudget: z.number(),
  spent: z.number(),
});

export const TransactionSchema = z.object({
  id: z.number().int(),
  description: z.string().min(1),
  amount: z.number(),
  transactionType: TransactionTypeSchema,
  costCenterId: z.number().int().nullable(),
  costCenterName: z.string(),
  occurredAt: z.string(),
  hasAnomaly: z.boolean(),
  anomalyReason: z.string().nullable(),
});

export const DashboardResponseSchema = z.object({
  summary: DashboardSummarySchema,
  costCenters: z.array(CostCenterSchema),
  recentTransactions: z.array(TransactionSchema),
});

export const BatchTransactionsResponseSchema = z.object({
  insertedCount: z.number().int().nonnegative(),
});

export type TransactionType = z.infer<typeof TransactionTypeSchema>;
export type AnalyzedItem = z.infer<typeof AnalyzedItemSchema>;
export type AuditItem = AnalyzedItem;
export type AnalyzeResponse = z.infer<typeof AnalyzeResponseSchema>;
export type DashboardSummary = z.infer<typeof DashboardSummarySchema>;
export type CostCenter = z.infer<typeof CostCenterSchema>;
export type Transaction = z.infer<typeof TransactionSchema>;
export type DashboardResponse = z.infer<typeof DashboardResponseSchema>;
export type BatchTransactionsResponse = z.infer<typeof BatchTransactionsResponseSchema>;

export interface ReviewDraftItem extends AnalyzedItem {
  localId: string;
}

export interface AnalysisMeta {
  modelUsed: string;
  latencyMs: number;
  usedFallback: boolean;
  warning: string | null;
}

export const DEFAULT_COST_CENTERS: CostCenter[] = [
  { id: 1, name: 'Operações & Logística', monthlyBudget: 15000, spent: 0 },
  { id: 2, name: 'Tecnologia & Cloud', monthlyBudget: 12000, spent: 0 },
  { id: 3, name: 'Administrativo & RH', monthlyBudget: 10000, spent: 0 },
  { id: 4, name: 'Comercial & Marketing', monthlyBudget: 8000, spent: 0 },
];

export const REAL_EXAMPLE_LINES = [
  '2026-12-10 | Recebimento Cliente Horizonte Ltda - Mensalidade SaaS | +R$ 18.500,00',
  '2026-12-10 | AWS Cloud Services - Fatura Mensal Infraestrutura | -R$ 1.450,00',
  '2026-12-11 | Transportadora Rápida Sul - Frete Lote #402 | -R$ 890,00',
  '2026-12-11 | Transportadora Rápida Sul - Frete Lote #402 | -R$ 890,00',
  '2026-12-12 | PIX sem descrição | -R$ 1.850,00',
  '2026-12-12 | Google Ads - Campanha Aquisição Q4 | -R$ 2.340,50',
].join('\n');
