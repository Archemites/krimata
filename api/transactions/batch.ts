import { getSql } from '../_lib/db.js';
import { checkRateLimit } from '../_lib/rate-limit.js';
import { BatchTransactionsRequestSchema } from '../_lib/schemas.js';

export async function POST(request: Request): Promise<Response> {
  const rateLimited = checkRateLimit(request, { key: 'batch', limit: 30, windowMs: 60_000 });
  if (rateLimited) {
    return rateLimited;
  }

  try {
    const body = await request.json().catch(() => null);
    const parsed = BatchTransactionsRequestSchema.safeParse(body);

    if (!parsed.success) {
      return Response.json(
        {
          error: 'Dados inválidos para salvamento em lote.',
          details: parsed.error.flatten(),
        },
        { status: 400 },
      );
    }

    const sql = getSql();
    const { items } = parsed.data;

    const results = await sql.transaction(
      items.map(
        (item) => sql`
          INSERT INTO transactions (
            cost_center_id,
            description,
            amount,
            transaction_type,
            occurred_at,
            has_anomaly,
            anomaly_reason,
            status
          )
          VALUES (
            ${item.suggestedCostCenterId},
            ${item.description},
            ${item.amount},
            ${item.transactionType},
            ${item.occurredAt}::date,
            ${item.hasAnomaly},
            ${item.anomalyReason ?? null},
            'APPROVED'
          )
          RETURNING id::int
        `,
      ),
    );

    return Response.json(
      {
        insertedCount: results.length,
      },
      { status: 201 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro ao salvar transações.';
    return Response.json({ error: message }, { status: 500 });
  }
}
