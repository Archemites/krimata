import { getSql } from './_lib/db.js';
import { analyzeTransactionsWithLlm } from './_lib/llm.js';
import { checkRateLimit } from './_lib/rate-limit.js';
import {
  AnalyzeRequestSchema,
  AnalyzeResponseSchema,
  CostCenterOption,
} from './_lib/schemas.js';

export async function POST(request: Request): Promise<Response> {
  const rateLimited = checkRateLimit(request, { key: 'analyze', limit: 20, windowMs: 60_000 });
  if (rateLimited) {
    return rateLimited;
  }

  try {
    const body = await request.json().catch(() => null);
    const parsedReq = AnalyzeRequestSchema.safeParse(body);

    if (!parsedReq.success) {
      return Response.json(
        {
          error: 'Payload inválido para análise.',
          details: parsedReq.error.flatten(),
        },
        { status: 400 },
      );
    }

    const sql = getSql();
    const costCenters = (await sql`
      SELECT id::int, name
      FROM cost_centers
      ORDER BY id ASC
    `) as CostCenterOption[];

    const { rawText, source } = parsedReq.data;
    const analysis = await analyzeTransactionsWithLlm(rawText, costCenters, source);

    const responsePayload = AnalyzeResponseSchema.parse({
      items: analysis.items,
      modelUsed: analysis.modelUsed,
      latencyMs: analysis.latencyMs,
      usedFallback: analysis.usedFallback,
      warning: analysis.warning,
    });

    const auditRawInput = source
      ? `[Planilha: ${source.fileName}${source.sheetName ? ` · Aba: ${source.sheetName}` : ''}]\n${rawText}`
      : rawText;

    try {
      await sql`
        INSERT INTO ai_audit_logs (
          raw_input,
          parsed_output,
          model_used,
          latency_ms
        )
        VALUES (
          ${auditRawInput},
          ${JSON.stringify(responsePayload.items)}::jsonb,
          ${responsePayload.modelUsed},
          ${responsePayload.latencyMs}
        )
      `;
    } catch (auditError) {
      console.error('Falha ao gravar ai_audit_logs:', auditError);
    }

    return Response.json(responsePayload);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro ao analisar lançamentos.';
    return Response.json({ error: message }, { status: 500 });
  }
}
