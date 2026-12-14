import { z } from 'zod';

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

export const TransactionTypeSchema = z.enum(['IN', 'OUT']);

export const AnalyzedItemSchema = z.object({
  description: z.string().trim().min(1).max(300),
  amount: z.coerce.number().nonnegative(),
  transaction_type: TransactionTypeSchema,
  suggested_cost_center: z.string().trim().min(1).max(100),
  occurred_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato YYYY-MM-DD'),
  has_anomaly: z.boolean(),
  anomaly_reason: z.string().trim().nullable(),
});

export const AnalyzedListSchema = z.array(AnalyzedItemSchema).min(1);

export const AnalyzeRequestSchema = z.object({
  rawText: z.string().trim().min(3, 'Informe ao menos um lançamento para análise.').max(20000),
});

export const BatchTransactionItemSchema = z.object({
  description: z.string().trim().min(1).max(300),
  amount: z.coerce.number().nonnegative(),
  transaction_type: TransactionTypeSchema,
  cost_center: z.string().trim().min(1).max(100),
  occurred_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  has_anomaly: z.boolean().default(false),
  anomaly_reason: z.string().trim().nullable().optional().default(null),
});

export const BatchTransactionsRequestSchema = z.object({
  items: z.array(BatchTransactionItemSchema).min(1, 'Envie ao menos uma transação para salvar.'),
});

export type AnalyzedItem = z.infer<typeof AnalyzedItemSchema>;
export type BatchTransactionItem = z.infer<typeof BatchTransactionItemSchema>;
