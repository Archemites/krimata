import { z } from 'zod';
import {
  AnalyzeSourceMetadata,
  AnalyzedItem,
  AnalyzedItemSchema,
  CostCenterOption,
} from './schemas.js';

const AnalyzedItemsArraySchema = z.array(AnalyzedItemSchema).min(1);
const LLM_FETCH_TIMEOUT_MS = 45_000;

export interface AnalyzeLlmResult {
  items: AnalyzedItem[];
  modelUsed: string;
  latencyMs: number;
  usedFallback: boolean;
  warning: string | null;
}

function buildSystemPrompt(costCenters: CostCenterOption[]): string {
  const today = new Date().toISOString().slice(0, 10);
  const costCenterList =
    costCenters.length > 0
      ? costCenters.map((cc) => `- id: ${cc.id}, name: "${cc.name}"`).join('\n')
      : '- id: null, name: "Operações & Logística"';

  return `Você é o KrimataOps AI, um auditor e copiloto especialista em triagem financeira e operacional.
Analise o texto livre, extrato, linhas CSV ou tabela de planilha enviada pelo usuário e extraia cada lançamento financeiro em JSON estrito.

Centros de custo disponíveis no banco de dados:
${costCenterList}

Regras obrigatórias:
1. Retorne APENAS um JSON válido no formato {"items": [...]} (ou um array JSON [...]), sem markdown e sem texto explicativo.
2. Quando o conteúdo vier de planilha ou tabela (colunas separadas por "|", ";", "," ou tabulação):
   - Use a linha de cabeçalho (se houver) para interpretar corretamente cada coluna (data, descrição/histórico, tipo, valor, crédito/débito, centro de custo, observações).
   - Ignore linhas de cabeçalho, linhas em branco e linhas de resumo/totalização (ex.: "Total", "Subtotal", "Saldo anterior", "Saldo final").
   - Considere colunas ou indicadores de tipo como "Entrada"/"Saída", "Crédito"/"Débito", "IN"/"OUT" e sinais negativos (ex.: "-1450.00" ou "(1.450,00)" como "OUT").
3. Normalize valores monetários brasileiros e internacionais (ex.: "R$ 1.250,90" -> 1250.90; "1450.00" -> 1450.00). O campo "amount" deve ser um número positivo (> 0).
4. Cada objeto deve ter exatamente as chaves:
   - "description": string (descrição limpa e objetiva do lançamento, máximo 255 caracteres)
   - "amount": number (valor numérico positivo)
   - "transactionType": "IN" | "OUT" ("IN" para entradas/receitas/recebimentos/créditos, "OUT" para saídas/despesas/pagamentos/débitos)
   - "suggestedCostCenterId": number | null (ID exato do centro de custo escolhido acima)
   - "suggestedCostCenterName": string (nome EXATO de um dos centros de custo listados acima)
   - "occurredAt": string no formato "YYYY-MM-DD" (converta datas "DD/MM/YYYY" para "YYYY-MM-DD"; se não houver data explícita, use "${today}")
   - "hasAnomaly": boolean
   - "anomalyReason": string | null (em português se hasAnomaly=true, caso contrário null)
5. Marque "hasAnomaly": true e preencha "anomalyReason" em português quando detectar:
   (a) Duplicidade no lote (mesma descrição e valor repetidos);
   (b) Descrição vaga ou genérica (ex.: "PIX diverso", "Despesa geral", "Pagamento avulso", "PIX sem descrição");
   (c) Valor muito discrepante ou suspeito frente ao padrão operacional.`;
}

function formatLlmInput(rawText: string, source?: AnalyzeSourceMetadata): string {
  if (!source) {
    return rawText;
  }
  const sheetPart = source.sheetName ? ` (aba "${source.sheetName}")` : '';
  return `Fonte: planilha "${source.fileName}"${sheetPart}\n\n${rawText}`;
}

function extractJsonPayload(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  try {
    const parsed = JSON.parse(candidate) as unknown;
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object' && 'items' in parsed) {
      return (parsed as { items: unknown }).items;
    }
  } catch {
    // Fallback to bracket slicing below
  }

  const start = candidate.indexOf('[');
  const end = candidate.lastIndexOf(']');
  if (start !== -1 && end !== -1 && end > start) {
    return JSON.parse(candidate.slice(start, end + 1));
  }

  return JSON.parse(candidate);
}

function reconcileCostCenters(
  items: AnalyzedItem[],
  costCenters: CostCenterOption[],
): AnalyzedItem[] {
  if (costCenters.length === 0) return items;

  const byId = new Map(costCenters.map((cc) => [cc.id, cc]));
  const byName = new Map(costCenters.map((cc) => [cc.name.toLowerCase(), cc]));
  const fallbackCc = costCenters[0];

  return items.map((item) => {
    const matchedByName = byName.get(item.suggestedCostCenterName.trim().toLowerCase());
    const matchedById =
      item.suggestedCostCenterId !== null ? byId.get(item.suggestedCostCenterId) : undefined;
    const resolved = matchedByName ?? matchedById ?? fallbackCc;

    return {
      ...item,
      suggestedCostCenterId: resolved.id,
      suggestedCostCenterName: resolved.name,
    };
  });
}

async function callGemini(
  rawText: string,
  costCenters: CostCenterOption[],
  source?: AnalyzeSourceMetadata,
): Promise<{ items: AnalyzedItem[]; model: string }> {
  const apiKey = process.env['GEMINI_API_KEY'] || process.env['GOOGLE_API_KEY'];
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY não configurada.');
  }

  const preferredModel = process.env['GEMINI_MODEL'] || 'gemini-4-hydrogen';
  const candidateModels =
    preferredModel === 'gemini-3.5-flash-lite'
      ? [preferredModel]
      : [preferredModel, 'gemini-3.5-flash-lite'];

  let lastError: Error | null = null;
  const promptInput = formatLlmInput(rawText, source);

  for (const model of candidateModels) {
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      signal: AbortSignal.timeout(LLM_FETCH_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
        'Api-Revision': '2026-05-20',
      },
      body: JSON.stringify({
        model,
        system_instruction: buildSystemPrompt(costCenters),
        input: promptInput,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    description: { type: 'string' },
                    amount: { type: 'number' },
                    transactionType: { type: 'string', enum: ['IN', 'OUT'] },
                    suggestedCostCenterId: { type: ['integer', 'null'] },
                    suggestedCostCenterName: { type: 'string' },
                    occurredAt: { type: 'string' },
                    hasAnomaly: { type: 'boolean' },
                    anomalyReason: { type: ['string', 'null'] },
                  },
                  required: [
                    'description',
                    'amount',
                    'transactionType',
                    'suggestedCostCenterId',
                    'suggestedCostCenterName',
                    'occurredAt',
                    'hasAnomaly',
                    'anomalyReason',
                  ],
                },
              },
            },
            required: ['items'],
          },
        },
      }),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      lastError = new Error(`Gemini HTTP ${response.status} (${model}): ${text.slice(0, 200)}`);
      if (response.status >= 500 || response.status === 429) {
        continue;
      }
      throw lastError;
    }

    const data = (await response.json()) as {
      steps?: Array<{
        type?: string;
        content?: Array<{ type?: string; text?: string }>;
      }>;
    };
    const outputSteps = data.steps?.filter((step) => step.type === 'model_output') ?? [];
    const lastStep = outputSteps[outputSteps.length - 1];
    const content =
      lastStep?.content
        ?.filter((c) => c.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text ?? '')
        .join('') ?? '';

    const extracted = extractJsonPayload(content);
    const validated = AnalyzedItemsArraySchema.parse(extracted);
    return { items: reconcileCostCenters(validated, costCenters), model };
  }

  throw lastError ?? new Error('Falha ao chamar Gemini.');
}

async function callAnthropic(
  rawText: string,
  costCenters: CostCenterOption[],
  source?: AnalyzeSourceMetadata,
): Promise<{ items: AnalyzedItem[]; model: string }> {
  const apiKey = process.env['ANTHROPIC_API_KEY'];
  if (!apiKey) {
    throw new Error('ANTHROPIC_API_KEY não configurada.');
  }

  const model = process.env['ANTHROPIC_MODEL'] || 'claude-sonnet-4-20250514';
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal: AbortSignal.timeout(LLM_FETCH_TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 8192,
      temperature: 0.1,
      system: buildSystemPrompt(costCenters),
      messages: [{ role: 'user', content: formatLlmInput(rawText, source) }],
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
  const extracted = extractJsonPayload(content);
  const validated = AnalyzedItemsArraySchema.parse(extracted);
  return { items: reconcileCostCenters(validated, costCenters), model };
}

async function callOpenAI(
  rawText: string,
  costCenters: CostCenterOption[],
  source?: AnalyzeSourceMetadata,
): Promise<{ items: AnalyzedItem[]; model: string }> {
  const apiKey = process.env['OPENAI_API_KEY'];
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY não configurada.');
  }

  const model = process.env['OPENAI_MODEL'] || 'gpt-4o-mini';
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    signal: AbortSignal.timeout(LLM_FETCH_TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: buildSystemPrompt(costCenters) },
        { role: 'user', content: formatLlmInput(rawText, source) },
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
  const extracted = extractJsonPayload(content);
  const validated = AnalyzedItemsArraySchema.parse(extracted);
  return { items: reconcileCostCenters(validated, costCenters), model };
}

function parseAmount(line: string): number {
  const matches = line.match(
    /-?\s*(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)/g,
  );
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

function matchCostCenter(
  description: string,
  costCenters: CostCenterOption[],
): CostCenterOption {
  if (costCenters.length === 0) {
    return { id: 0, name: 'Operações & Logística' };
  }

  const lower = description.toLowerCase();

  const findByPattern = (pattern: RegExp): CostCenterOption | undefined =>
    costCenters.find((cc) => pattern.test(cc.name.toLowerCase()));

  if (/aws|azure|gcp|vercel|neon|cloud|servidor|hosting|saas|github|openai|anthropic|software|licença/.test(lower)) {
    return findByPattern(/tecnologia|cloud|infra|software/) ?? costCenters[0];
  }
  if (/ads|google ads|meta|marketing|campanha|evento|comercial|vendas|cliente/.test(lower)) {
    return findByPattern(/comercial|marketing|vendas|receita/) ?? costCenters[0];
  }
  if (/folha|salário|benefício|vale|plano de saúde|rh|administrativo|contabilidade|aluguel|escritório/.test(lower)) {
    return findByPattern(/administrativo|rh|pessoal/) ?? costCenters[0];
  }
  if (/frete|logística|correios|uber|viagem|operação|equipamento|transporte|fornecedor/.test(lower)) {
    return findByPattern(/operaç|logística/) ?? costCenters[0];
  }

  return costCenters[0];
}

function isVagueDescription(description: string): boolean {
  const normalized = description
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  return (
    /^(pix diverso|despesa geral|pagamento avulso|pix sem descricao|transferencia avulsa|gasto diverso|lancamento operacional|outros)$/.test(
      normalized,
    ) ||
    normalized.includes('pix diverso') ||
    normalized.includes('despesa geral') ||
    normalized.includes('pagamento avulso') ||
    normalized.includes('pix sem descricao')
  );
}

interface TabularHeaderMap {
  delimiter: string;
  dateIdx: number;
  descIdx: number;
  amountIdx: number;
  creditIdx: number;
  debitIdx: number;
  typeIdx: number;
  costCenterIdx: number;
}

const SUMMARY_ROW_REGEX =
  /^["']?(total|subtotal|saldo(\s+(anterior|final|atual|inicial))?)["']?(\s|$|[,;|\t])/i;

function normalizeHeaderToken(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/["']/g, '')
    .trim();
}

function splitDelimitedRow(line: string, delimiter: string): string[] {
  return line.split(delimiter).map((cell) => cell.replace(/^["']|["']$/g, '').trim());
}

function detectTabularHeader(firstLine: string): TabularHeaderMap | null {
  const delimiters = ['|', ';', '\t', ','];
  for (const delimiter of delimiters) {
    if (!firstLine.includes(delimiter)) continue;
    const cells = splitDelimitedRow(firstLine, delimiter);
    if (cells.length < 2) continue;

    let dateIdx = -1;
    let descIdx = -1;
    let amountIdx = -1;
    let creditIdx = -1;
    let debitIdx = -1;
    let typeIdx = -1;
    let costCenterIdx = -1;
    let matchedKeywords = 0;

    cells.forEach((cell, idx) => {
      const token = normalizeHeaderToken(cell);
      if (!token) return;
      if (dateIdx === -1 && /\b(data|date|dt|competencia|vencimento|ocorr)\b/.test(token)) {
        dateIdx = idx;
        matchedKeywords += 1;
      } else if (
        descIdx === -1 &&
        /\b(descri|historico|hist|lancamento|memorando|titulo|nome|detalhe|item|observ)\b/.test(token)
      ) {
        descIdx = idx;
        matchedKeywords += 1;
      } else if (
        creditIdx === -1 &&
        /\b(credito|entrada|receita|recebido)\b/.test(token)
      ) {
        creditIdx = idx;
        matchedKeywords += 1;
      } else if (
        debitIdx === -1 &&
        /\b(debito|saida|despesa|pago|pagamento)\b/.test(token)
      ) {
        debitIdx = idx;
        matchedKeywords += 1;
      } else if (
        amountIdx === -1 &&
        /\b(valor|amount|montante|total|quantia|preco)\b/.test(token)
      ) {
        amountIdx = idx;
        matchedKeywords += 1;
      } else if (typeIdx === -1 && /\b(tipo|type|natureza|moviment|dc)\b/.test(token)) {
        typeIdx = idx;
        matchedKeywords += 1;
      } else if (
        costCenterIdx === -1 &&
        /\b(centro|custo|categoria|departamento|area|setor)\b/.test(token)
      ) {
        costCenterIdx = idx;
        matchedKeywords += 1;
      }
    });

    if (matchedKeywords >= 2) {
      return {
        delimiter,
        dateIdx,
        descIdx,
        amountIdx,
        creditIdx,
        debitIdx,
        typeIdx,
        costCenterIdx,
      };
    }
  }
  return null;
}

function parseSignedAmount(rawCell: string): { value: number; isNegative: boolean } {
  const trimmed = rawCell.trim();
  const isParenNegative = /^\(.*\)$/.test(trimmed);
  const isMinus = trimmed.startsWith('-') || /^R\$\s*-/i.test(trimmed);
  const cleaned = trimmed.replace(/[()]/g, '');
  return {
    value: parseAmount(cleaned),
    isNegative: isParenNegative || isMinus,
  };
}

function fallbackParseTransactions(
  rawText: string,
  costCenters: CostCenterOption[],
): AnalyzedItem[] {
  const today = new Date().toISOString().slice(0, 10);
  const nonEmptyLines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const headerMap = nonEmptyLines.length > 0 ? detectTabularHeader(nonEmptyLines[0]) : null;
  const dataLines = headerMap
    ? nonEmptyLines.slice(1)
    : nonEmptyLines.filter((l) => !/^(data|date)[,;|\t]/i.test(l));

  const parsedLines = dataLines
    .filter((line) => !SUMMARY_ROW_REGEX.test(line))
    .map((line) => {
      if (headerMap) {
        const cells = splitDelimitedRow(line, headerMap.delimiter);
        const rawDesc =
          (headerMap.descIdx >= 0 ? cells[headerMap.descIdx] : '') ||
          cells.find(
            (c, i) =>
              i !== headerMap.dateIdx &&
              i !== headerMap.amountIdx &&
              i !== headerMap.creditIdx &&
              i !== headerMap.debitIdx &&
              i !== headerMap.typeIdx &&
              c.length > 0,
          ) ||
          'Lançamento operacional';

        if (/^(total|subtotal|saldo(\s+(anterior|final|atual|inicial))?)$/i.test(rawDesc.trim())) {
          return null;
        }

        const dateCell = headerMap.dateIdx >= 0 ? (cells[headerMap.dateIdx] ?? '') : line;
        const occurredAt = parseDate(dateCell, today);

        let amount = 0;
        let isNegative = false;
        let explicitType: 'IN' | 'OUT' | null = null;

        if (headerMap.creditIdx >= 0 || headerMap.debitIdx >= 0) {
          const creditParsed =
            headerMap.creditIdx >= 0
              ? parseSignedAmount(cells[headerMap.creditIdx] ?? '')
              : { value: 0, isNegative: false };
          const debitParsed =
            headerMap.debitIdx >= 0
              ? parseSignedAmount(cells[headerMap.debitIdx] ?? '')
              : { value: 0, isNegative: false };

          if (creditParsed.value > 0) {
            amount = creditParsed.value;
            explicitType = 'IN';
          } else if (debitParsed.value > 0) {
            amount = debitParsed.value;
            explicitType = 'OUT';
          }
        }

        if (amount === 0 && headerMap.amountIdx >= 0) {
          const amtParsed = parseSignedAmount(cells[headerMap.amountIdx] ?? '');
          amount = amtParsed.value;
          isNegative = amtParsed.isNegative;
        } else if (amount === 0) {
          const amtParsed = parseSignedAmount(line);
          amount = amtParsed.value;
          isNegative = amtParsed.isNegative;
        }

        if (!explicitType && headerMap.typeIdx >= 0) {
          const typeToken = normalizeHeaderToken(cells[headerMap.typeIdx] ?? '');
          if (/^(in|entrada|credito|receita|c)$/.test(typeToken) || typeToken.includes('entrada')) {
            explicitType = 'IN';
          } else if (
            /^(out|saida|debito|despesa|d)$/.test(typeToken) ||
            typeToken.includes('saida')
          ) {
            explicitType = 'OUT';
          }
        }

        const isIncomeFromText =
          /(^|\s)\+|receita|recebimento|pix recebido|fatura paga|cliente|venda|entrada/i.test(
            rawDesc,
          ) && !/estorno|reembolso de despesa/i.test(rawDesc);

        const transactionType: 'IN' | 'OUT' =
          explicitType ?? (isNegative ? 'OUT' : isIncomeFromText ? 'IN' : 'OUT');

        const explicitCcCell =
          headerMap.costCenterIdx >= 0 ? (cells[headerMap.costCenterIdx] ?? '').trim() : '';
        const explicitCc = explicitCcCell
          ? costCenters.find(
              (cc) => cc.name.toLowerCase() === explicitCcCell.toLowerCase(),
            )
          : undefined;
        const matchedCc = explicitCc ?? matchCostCenter(rawDesc, costCenters);

        return {
          description: rawDesc.slice(0, 255),
          amount: amount > 0 ? amount : 1,
          transactionType,
          suggestedCostCenterId: costCenters.length > 0 ? matchedCc.id : null,
          suggestedCostCenterName: matchedCc.name,
          occurredAt,
          hasAnomaly: false,
          anomalyReason: null as string | null,
        };
      }

      const occurredAt = parseDate(line, today);
      const amount = parseAmount(line);
      const hasNegativeSign = /(?:^|[\s|;])-(?:\s*R\$)?\s*\d/.test(line);
      const isIncome =
        !hasNegativeSign &&
        /(^|\s)\+|receita|recebimento|pix recebido|fatura paga|cliente|venda|entrada/i.test(line) &&
        !/estorno|reembolso de despesa/i.test(line);
      const transactionType: 'IN' | 'OUT' = isIncome ? 'IN' : 'OUT';

      const cleanDesc =
        line
          .replace(/\b\d{4}-\d{2}-\d{2}\b/g, '')
          .replace(/\b\d{2}\/\d{2}\/\d{4}\b/g, '')
          .replace(/[+-]?\s*R\$\s*[\d.,]+/gi, '')
          .replace(/[-+]?\s*\b\d{1,3}(?:\.\d{3})*(?:,\d{2})\b/g, '')
          .replace(/[,;|]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim() || 'Lançamento operacional';

      const matchedCc = matchCostCenter(cleanDesc, costCenters);

      return {
        description: cleanDesc.slice(0, 255),
        amount: amount > 0 ? amount : 1,
        transactionType,
        suggestedCostCenterId: costCenters.length > 0 ? matchedCc.id : null,
        suggestedCostCenterName: matchedCc.name,
        occurredAt,
        hasAnomaly: false,
        anomalyReason: null as string | null,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const outAmounts = parsedLines
    .filter((d) => d.transactionType === 'OUT' && d.amount > 0)
    .map((d) => d.amount)
    .sort((a, b) => a - b);
  const medianOut = outAmounts.length > 0 ? outAmounts[Math.floor(outAmounts.length / 2)] : 0;

  const seen = new Map<string, number>();
  const analyzed: AnalyzedItem[] = parsedLines.map((item) => {
    const key = `${item.description.toLowerCase()}|${item.amount.toFixed(2)}`;
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);

    if (count > 1) {
      return {
        ...item,
        hasAnomaly: true,
        anomalyReason: 'Possível cobrança duplicada no mesmo lote (mesma descrição e valor).',
      };
    }

    if (isVagueDescription(item.description)) {
      return {
        ...item,
        hasAnomaly: true,
        anomalyReason: 'Descrição vaga ou genérica; requer detalhamento para auditoria.',
      };
    }

    if (
      item.transactionType === 'OUT' &&
      medianOut > 0 &&
      item.amount >= medianOut * 4 &&
      item.amount > 2000
    ) {
      return {
        ...item,
        hasAnomaly: true,
        anomalyReason: 'Valor muito discrepante em relação à mediana dos gastos do lote.',
      };
    }

    return item;
  });

  return AnalyzedItemsArraySchema.parse(analyzed);
}

export async function analyzeTransactionsWithLlm(
  rawText: string,
  costCenters: CostCenterOption[],
  source?: AnalyzeSourceMetadata,
): Promise<AnalyzeLlmResult> {
  const startedAt = Date.now();
  const preferred = (
    process.env['LLM_PROVIDER'] ||
    (process.env['GEMINI_API_KEY'] || process.env['GOOGLE_API_KEY'] ? 'gemini' : 'anthropic')
  ).toLowerCase();

  const registry: Record<
    string,
    { enabled: () => boolean; run: () => Promise<{ items: AnalyzedItem[]; model: string }> }
  > = {
    gemini: {
      enabled: () => Boolean(process.env['GEMINI_API_KEY'] || process.env['GOOGLE_API_KEY']),
      run: () => callGemini(rawText, costCenters, source),
    },
    anthropic: {
      enabled: () => Boolean(process.env['ANTHROPIC_API_KEY']),
      run: () => callAnthropic(rawText, costCenters, source),
    },
    openai: {
      enabled: () => Boolean(process.env['OPENAI_API_KEY']),
      run: () => callOpenAI(rawText, costCenters, source),
    },
  };

  const orderedNames = [
    ...(preferred in registry ? [preferred] : []),
    ...Object.keys(registry).filter((name) => name !== preferred),
  ];

  const attempts = orderedNames
    .filter((name) => registry[name].enabled())
    .map((name) => registry[name]);

  const errors: string[] = [];
  for (const attempt of attempts) {
    try {
      const result = await attempt.run();
      return {
        items: AnalyzedItemsArraySchema.parse(result.items),
        modelUsed: result.model,
        latencyMs: Math.max(0, Date.now() - startedAt),
        usedFallback: false,
        warning: null,
      };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  const fallbackItems = fallbackParseTransactions(rawText, costCenters);
  return {
    items: fallbackItems,
    modelUsed: 'deterministic-fallback-v1',
    latencyMs: Math.max(0, Date.now() - startedAt),
    usedFallback: true,
    warning:
      errors.length > 0
        ? `Análise via fallback local após falha na IA (${errors[0]}).`
        : 'Análise via fallback local (nenhuma chave de LLM configurada).',
  };
}
