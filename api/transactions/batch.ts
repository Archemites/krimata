import { getSql } from '../_db.js';
import { BatchTransactionsRequestSchema } from '../_schemas.js';

export async function POST(request: Request): Promise<Response> {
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
    const inserted: unknown[] = [];

    for (const item of parsed.data.items) {
      const [row] = await sql`
        INSERT INTO transactions (
          description,
          amount,
          transaction_type,
          cost_center,
          occurred_at,
          has_anomaly,
          anomaly_reason
        )
        VALUES (
          ${item.description},
          ${item.amount},
          ${item.transaction_type},
          ${item.cost_center},
          ${item.occurred_at}::date,
          ${item.has_anomaly},
          ${item.anomaly_reason ?? null}
        )
        RETURNING
          id::int,
          description,
          amount::float8,
          transaction_type,
          cost_center,
          to_char(occurred_at, 'YYYY-MM-DD') AS occurred_at,
          has_anomaly,
          anomaly_reason,
          created_at
      `;
      if (row) {
        inserted.push(row);
      }
    }

    return Response.json(
      {
        insertedCount: inserted.length,
        transactions: inserted,
      },
      { status: 201 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro ao salvar transações.';
    return Response.json({ error: message }, { status: 500 });
  }
}
