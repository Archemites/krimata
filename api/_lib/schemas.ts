import { z } from 'zod';

export const TransactionTypeSchema = z.enum(['IN', 'OUT']);

export const AnalyzeRequestSchema = z.object({
  rawText: z
    .string()
    .trim()
    .min(5, 'Informe ao menos 5 caracteres para análise.')
    .max(15000, 'Limite máximo de 15.000 caracteres.'),
});

export const AnalyzedItemSchema = z.object({
  description: z.string().trim().min(1).max(255),
  amount: z.coerce.number().positive(),
  transactionType: TransactionTypeSchema,
  suggestedCostCenterId: z.number().int().nullable(),
  suggestedCostCenterName: z.string().trim().min(1),
  occurredAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato YYYY-MM-DD.'),
  hasAnomaly: z.boolean(),
  anomalyReason: z.string().trim().nullable(),
});

export const AnalyzeResponseSchema = z.object({
  items: z.array(AnalyzedItemSchema).min(1),
  modelUsed: z.string(),
  latencyMs: z.number().int().nonnegative(),
  usedFallback: z.boolean().optional(),
  warning: z.string().nullable().optional(),
});

export const BatchTransactionsRequestSchema = z.object({
  items: z.array(AnalyzedItemSchema).min(1, 'Envie ao menos um lançamento para salvar.'),
});

export type TransactionType = z.infer<typeof TransactionTypeSchema>;
export type AnalyzeRequest = z.infer<typeof AnalyzeRequestSchema>;
export type AnalyzedItem = z.infer<typeof AnalyzedItemSchema>;
export type AnalyzeResponse = z.infer<typeof AnalyzeResponseSchema>;
export type BatchTransactionsRequest = z.infer<typeof BatchTransactionsRequestSchema>;

export interface CostCenterOption {
  id: number;
  name: string;
}
