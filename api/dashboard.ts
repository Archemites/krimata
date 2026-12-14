import { getSql } from './_db.js';

export async function GET(_request: Request): Promise<Response> {
  try {
    const sql = getSql();

    const [totalsRow] = await sql`
      SELECT
        COALESCE(SUM(CASE WHEN transaction_type = 'IN' THEN amount ELSE 0 END), 0)::float8 AS total_in,
        COALESCE(SUM(CASE WHEN transaction_type = 'OUT' THEN amount ELSE 0 END), 0)::float8 AS total_out,
        COALESCE(SUM(CASE WHEN transaction_type = 'IN' THEN amount ELSE -amount END), 0)::float8 AS balance,
        COUNT(*) FILTER (WHERE has_anomaly = true)::int AS anomaly_count,
        COUNT(*)::int AS transaction_count
      FROM transactions
    `;

    const byCostCenter = await sql`
      SELECT
        cost_center,
        COALESCE(SUM(CASE WHEN transaction_type = 'OUT' THEN amount ELSE 0 END), 0)::float8 AS total_out,
        COALESCE(SUM(CASE WHEN transaction_type = 'IN' THEN amount ELSE 0 END), 0)::float8 AS total_in,
        COUNT(*)::int AS count
      FROM transactions
      GROUP BY cost_center
      ORDER BY total_out DESC, count DESC
    `;

    const recentTransactions = await sql`
      SELECT
        id::int,
        description,
        amount::float8,
        transaction_type,
        cost_center,
        to_char(occurred_at, 'YYYY-MM-DD') AS occurred_at,
        has_anomaly,
        anomaly_reason,
        created_at
      FROM transactions
      ORDER BY occurred_at DESC, id DESC
      LIMIT 100
    `;

    const recentAuditLogs = await sql`
      SELECT
        id::int,
        provider,
        model,
        used_fallback,
        error_message,
        jsonb_array_length(parsed_items)::int AS items_count,
        created_at
      FROM ai_audit_logs
      ORDER BY id DESC
      LIMIT 25
    `;

    return Response.json({
      totals: totalsRow ?? {
        total_in: 0,
        total_out: 0,
        balance: 0,
        anomaly_count: 0,
        transaction_count: 0,
      },
      by_cost_center: byCostCenter,
      recent_transactions: recentTransactions,
      recent_audit_logs: recentAuditLogs,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro ao carregar dashboard.';
    return Response.json({ error: message }, { status: 500 });
  }
}
