import { getSql } from './_lib/db.js';

export async function GET(_request: Request): Promise<Response> {
  try {
    const sql = getSql();

    const [summaryRow] = await sql`
      SELECT
        COALESCE(SUM(CASE WHEN transaction_type = 'IN' THEN amount ELSE 0 END), 0)::float8 AS "totalIn",
        COALESCE(SUM(CASE WHEN transaction_type = 'OUT' THEN amount ELSE 0 END), 0)::float8 AS "totalOut",
        COALESCE(SUM(CASE WHEN transaction_type = 'IN' THEN amount ELSE -amount END), 0)::float8 AS "balance",
        COUNT(*) FILTER (WHERE has_anomaly = true)::int AS "anomalyCount"
      FROM transactions
      WHERE status = 'APPROVED'
    `;

    const costCenters = await sql`
      SELECT
        cc.id::int AS "id",
        cc.name AS "name",
        cc.monthly_budget::float8 AS "monthlyBudget",
        COALESCE(
          SUM(
            CASE
              WHEN t.transaction_type = 'OUT' AND t.status = 'APPROVED' THEN t.amount
              ELSE 0
            END
          ),
          0
        )::float8 AS "spent"
      FROM cost_centers cc
      LEFT JOIN transactions t ON t.cost_center_id = cc.id
      GROUP BY cc.id, cc.name, cc.monthly_budget
      ORDER BY cc.id ASC
    `;

    const recentTransactions = await sql`
      SELECT
        t.id::int AS "id",
        t.description AS "description",
        t.amount::float8 AS "amount",
        t.transaction_type AS "transactionType",
        t.cost_center_id::int AS "costCenterId",
        COALESCE(cc.name, 'Sem centro de custo') AS "costCenterName",
        to_char(t.occurred_at, 'YYYY-MM-DD') AS "occurredAt",
        t.has_anomaly AS "hasAnomaly",
        t.anomaly_reason AS "anomalyReason"
      FROM transactions t
      LEFT JOIN cost_centers cc ON cc.id = t.cost_center_id
      WHERE t.status = 'APPROVED'
      ORDER BY t.occurred_at DESC, t.id DESC
      LIMIT 100
    `;

    return Response.json({
      summary: summaryRow ?? {
        totalIn: 0,
        totalOut: 0,
        balance: 0,
        anomalyCount: 0,
      },
      costCenters,
      recentTransactions,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro ao carregar dashboard.';
    return Response.json({ error: message }, { status: 500 });
  }
}
