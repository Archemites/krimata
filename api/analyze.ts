import { getSql } from './_db.js';
import {
  AnalyzedItem,
  AnalyzedListSchema,
  AnalyzeRequestSchema,
  COST_CENTERS,
} from './_schemas.js';

const SYSTEM_PROMPT = `Você é o LedgerOps AI, um copiloto especialista em triagem, categorização e auditoria financeira.
Analise o texto não estruturado ou CSV enviado pelo usuário e extraia cada lançamento financeiro em um array JSON estrito.

Regras obrigatórias:
1. Retorne APENAS um JSON array válido (sem texto extra, sem markdown).
2. Cada objeto deve ter exatamente as chaves:
   - "description": string (descrição limpa e objetiva do lançamento)
   - "amount": number (valor numérico positivo >= 0)
   - "transaction_type": "IN" | "OUT" ("IN" para entradas/receitas/recebimentos, "OUT" para saídas/despesas/pagamentos)
   - "suggested_cost_center": string — escolha exatamente um dentre: ${COST_CENTERS.join(', ')}
   - "occurred_at": string no formato "YYYY-MM-DD" (se não houver data explícita, use "${new Date().toISOString().slice(0, 10)}")
   - "has_anomaly": boolean (true se detectar cobrança duplicada, valor muito fora do padrão, taxa suspeita ou descrição inconsistente)
   - "anomaly_reason": string | null (explicação curta em português se has_anomaly=true, caso contrário null)`;

function extractJsonArray(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('[');
  const end = candidate.lastIndexOf(']');
  if (start !== -1 && end !== -1 && end > start) {
    return JSON.parse(candidate.slice(start, end + 1));
  }
  return JSON.parse(candidate);
}

async function callAiGateway(rawText: string): Promise<{ items: AnalyzedItem[]; model: string }> {
  const apiKey = process.env['AI_GATEWAY_API_KEY'];
  if (!apiKey) {
    throw new Error('AI_GATEWAY_API_KEY não configurada.');
  }
  const model = process.env['AI_GATEWAY_MODEL'] || 'anthropic/claude-sonnet-4';

  const response = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: rawText },
      ],
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Vercel AI Gateway HTTP ${response.status}: ${text.slice(0, 200)}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content ?? '';
  const parsed = extractJsonArray(content);
  return { items: AnalyzedListSchema.parse(parsed), model };
}

async function callAnthropic(rawText: string): Promise<{ items: AnalyzedItem[]; model: string }> {
  const apiKey = process.env['ANTHROPIC_API_KEY'];
  if (!apiKey) {
    throw new Error('ANTHROPIC_API_KEY não configurada.');
  }
  const model = process.env['ANTHROPIC_MODEL'] || 'claude-sonnet-4-20250514';

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 2048,
      temperature: 0.1,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: rawText }],
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Anthropic HTTP ${response.status}: ${text.slice(0, 200)}`);
  }

  const data = (await response.json()) as {
    content?: Array<{ type?: string; text?: string }>;
  };
  const content = data.content?.find((c) => c.type === 'text')?.text ?? '';
  const parsed = extractJsonArray(content);
  return { items: AnalyzedListSchema.parse(parsed), model };
}

async function callOpenAI(rawText: string): Promise<{ items: AnalyzedItem[]; model: string }> {
  const apiKey = process.env['OPENAI_API_KEY'];
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY não configurada.');
  }
  const model = process.env['OPENAI_MODEL'] || 'gpt-4o-mini';

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: rawText },
      ],
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`OpenAI HTTP ${response.status}: ${text.slice(0, 200)}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content ?? '';
  const parsed = extractJsonArray(content);
  return { items: AnalyzedListSchema.parse(parsed), model };
}

function parseAmount(line: string): number {
  const matches = line.match(/-?\s*(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)/g);
  if (!matches || matches.length === 0) return 0;
  const raw = matches[matches.length - 1]
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '')
    .replace(/^-/, '');

  if (raw.includes(',') && raw.includes('.')) {
    return Number(raw.replace(/\./g, '').replace(',', '.')) || 0;
  }
  if (raw.includes(',')) {
    return Number(raw.replace(',', '.')) || 0;
  }
  return Number(raw) || 0;
}

function parseDate(line: string, fallbackDate: string): string {
  const isoMatch = line.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];

  const brMatch = line.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
  if (brMatch) return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;

  return fallbackDate;
}

function inferCostCenter(text: string, type: 'IN' | 'OUT'): string {
  const lower = text.toLowerCase();
  if (type === 'IN') return 'Receita de Clientes';
  if (/aws|azure|gcp|vercel|neon|cloud|servidor|hosting/.test(lower)) return 'Infraestrutura & Cloud';
  if (/saas|notion|slack|figma|github|openai|anthropic|assinatura|licença/.test(lower)) return 'Software & SaaS';
  if (/frete|logística|correios|uber|viagem|operação|equipamento|escritório/.test(lower)) return 'Operações & Logística';
  if (/ads|google ads|meta|marketing|campanha|evento/.test(lower)) return 'Marketing & Vendas';
  if (/folha|salário|benefício|vale|plano de saúde|rh/.test(lower)) return 'Pessoal & Benefícios';
  if (/imposto|darf|das|iss|taxa|iof|tarifa/.test(lower)) return 'Impostos & Taxas';
  return 'Outros';
}

function fallbackParseTransactions(rawText: string): AnalyzedItem[] {
  const today = new Date().toISOString().slice(0, 10);
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .filter((l) => !/^(data|date)[,;|\t]/i.test(l));

  const draft = lines.map((line) => {
    const occurred_at = parseDate(line, today);
    const amount = parseAmount(line);
    const isIncome =
      /(^|\s)\+|receita|recebimento|pix recebido|fatura paga|cliente|venda|entrada/i.test(line) &&
      !/estorno|reembolso de despesa/i.test(line);
    const transaction_type: 'IN' | 'OUT' = isIncome ? 'IN' : 'OUT';

    const cleanDesc = line
      .replace(/\b\d{4}-\d{2}-\d{2}\b/g, '')
      .replace(/\b\d{2}\/\d{2}\/\d{4}\b/g, '')
      .replace(/[+-]?\s*R\$\s*[\d.,]+/gi, '')
      .replace(/[,;|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Lançamento operacional';

    return {
      description: cleanDesc.slice(0, 280),
      amount,
      transaction_type,
      suggested_cost_center: inferCostCenter(cleanDesc, transaction_type),
      occurred_at,
      has_anomaly: false,
      anomaly_reason: null as string | null,
    };
  });

  const outAmounts = draft
    .filter((d) => d.transaction_type === 'OUT' && d.amount > 0)
    .map((d) => d.amount)
    .sort((a, b) => a - b);
  const medianOut = outAmounts.length > 0 ? outAmounts[Math.floor(outAmounts.length / 2)] : 0;

  const seen = new Map<string, number>();
  const analyzed: AnalyzedItem[] = draft.map((item) => {
    const key = `${item.description.toLowerCase()}|${item.amount.toFixed(2)}`;
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);

    if (count > 1) {
      return {
        ...item,
        has_anomaly: true,
        anomaly_reason: 'Possível cobrança duplicada (mesma descrição e valor).',
      };
    }

    if (item.transaction_type === 'OUT' && medianOut > 0 && item.amount >= medianOut * 4 && item.amount > 2000) {
      return {
        ...item,
        has_anomaly: true,
        anomaly_reason: 'Valor muito acima da mediana dos gastos do lote.',
      };
    }

    return item;
  });

  return AnalyzedListSchema.parse(analyzed);
}

export async function POST(request: Request): Promise<Response> {
  try {
    const body = await request.json().catch(() => null);
    const parsedReq = AnalyzeRequestSchema.safeParse(body);

    if (!parsedReq.success) {
      return Response.json(
        {
          error: 'Texto inválido para análise.',
          details: parsedReq.error.flatten(),
        },
        { status: 400 },
      );
    }

    const { rawText } = parsedReq.data;
    const preferred = (process.env['AI_PROVIDER'] || 'ai-gateway').toLowerCase();

    let items: AnalyzedItem[] | null = null;
    let provider = preferred;
    let model: string | null = null;
    let usedFallback = false;
    let warning: string | null = null;

    const attempts: Array<{ name: string; run: () => Promise<{ items: AnalyzedItem[]; model: string }> }> = [];

    if (preferred === 'anthropic') {
      if (process.env['ANTHROPIC_API_KEY']) attempts.push({ name: 'anthropic', run: () => callAnthropic(rawText) });
      if (process.env['AI_GATEWAY_API_KEY']) attempts.push({ name: 'ai-gateway', run: () => callAiGateway(rawText) });
      if (process.env['OPENAI_API_KEY']) attempts.push({ name: 'openai', run: () => callOpenAI(rawText) });
    } else if (preferred === 'openai') {
      if (process.env['OPENAI_API_KEY']) attempts.push({ name: 'openai', run: () => callOpenAI(rawText) });
      if (process.env['AI_GATEWAY_API_KEY']) attempts.push({ name: 'ai-gateway', run: () => callAiGateway(rawText) });
      if (process.env['ANTHROPIC_API_KEY']) attempts.push({ name: 'anthropic', run: () => callAnthropic(rawText) });
    } else {
      if (process.env['AI_GATEWAY_API_KEY']) attempts.push({ name: 'ai-gateway', run: () => callAiGateway(rawText) });
      if (process.env['ANTHROPIC_API_KEY']) attempts.push({ name: 'anthropic', run: () => callAnthropic(rawText) });
      if (process.env['OPENAI_API_KEY']) attempts.push({ name: 'openai', run: () => callOpenAI(rawText) });
    }

    const errors: string[] = [];
    for (const attempt of attempts) {
      try {
        const result = await attempt.run();
        items = result.items;
        provider = attempt.name;
        model = result.model;
        break;
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }

    if (!items) {
      items = fallbackParseTransactions(rawText);
      provider = 'fallback-heuristic';
      model = 'deterministic-v1';
      usedFallback = true;
      warning =
        errors.length > 0
          ? `Análise via fallback local após falha na IA (${errors[0]}).`
          : 'Análise via fallback local (nenhuma chave de IA configurada).';
    }

    let auditLogId: number | null = null;
    try {
      const sql = getSql();
      const [logRow] = await sql`
        INSERT INTO ai_audit_logs (
          raw_text,
          provider,
          model,
          parsed_items,
          used_fallback,
          error_message
        )
        VALUES (
          ${rawText},
          ${provider},
          ${model},
          ${JSON.stringify(items)}::jsonb,
          ${usedFallback},
          ${warning}
        )
        RETURNING id::int
      `;
      auditLogId = logRow?.['id'] ?? null;
    } catch {
      // Não bloqueia a resposta da triagem caso o log falhe
    }

    return Response.json({
      items,
      meta: {
        provider,
        model,
        usedFallback,
        auditLogId,
        warning,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro ao analisar lançamentos.';
    return Response.json({ error: message }, { status: 500 });
  }
}
