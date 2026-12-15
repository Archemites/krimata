# SPEC.md — KrimataOps AI (Copiloto de Finanças & Operações)

## 1. Visão Geral e Arquitetura
Aplicação full-stack AI-Native para triagem, categorização automática e auditoria de lançamentos financeiros e operacionais a partir de texto livre ou linhas de extrato/CSV.

### Stack Obrigatória
- **Frontend:** Angular 21 (Standalone Components, Signals, nova sintaxe `@if` / `@for`, `HttpClient` com `withFetch()`, CSS moderno ou Tailwind CSS).
- **Backend:** TypeScript rodando como Vercel Serverless Functions na pasta `/api`.
- **Validação de Contratos:** `zod` (compartilhado ou replicado entre `/api` e frontend).
- **Banco de Dados:** PostgreSQL (Neon) usando `@neondatabase/serverless` (`neon()`) com queries SQL parametrizadas. **Não usar** `pg.Pool` tradicional nem ORMs pesados (Prisma/TypeORM) para evitar cold start lento e esgotamento de conexões em serverless.
- **Inteligência Artificial:** Chamada via `fetch` nativo para a API configurada em `LLM_PROVIDER` (`anthropic` ou `openai`), forçando saída em JSON válido e validando o payload com Zod antes de responder ao cliente.

---

## 2. Estrutura de Diretórios

```text
krimataops-ai/
├── api/
│   ├── _lib/
│   │   ├── db.ts              # Cliente Neon (@neondatabase/serverless)
│   │   ├── schemas.ts         # Schemas Zod de entrada/saída e tipos TS
│   │   └── llm.ts             # Integração com Claude/OpenAI + prompt de auditoria
│   ├── dashboard.ts           # GET /api/dashboard
│   ├── analyze.ts             # POST /api/analyze
│   └── transactions/
│       └── batch.ts           # POST /api/transactions/batch
├── src/
│   └── app/
│       ├── core/
│       │   ├── models/        # Interfaces TypeScript (Transaction, CostCenter, AuditItem)
│       │   └── services/      # LedgerApiService usando HttpClient + Signals
│       ├── features/
│       │   ├── dashboard/     # Cards de KPIs, resumo por centro de custo e histórico
│       │   ├── triage/        # Input de texto/CSV + botão "Preencher Exemplo Real"
│       │   └── review-table/  # Mesa de revisão (human-in-the-loop) antes de salvar
│       ├── app.component.ts
│       └── app.config.ts
├── .env.example
├── vercel.json
├── schema.sql
└── SPEC.md
```

---

## 3. Configuração Crítica (`vercel.json` e `.env.example`)

### `vercel.json`
Garante que rotas `/api/*` sejam executadas pelas Serverless Functions e qualquer outra rota caia no `index.html` do Angular:

```json
{
  "rewrites": [
    { "source": "/api/(.*)", "destination": "/api/$1" },
    { "source": "/((?!api/).*)", "destination": "/index.html" }
  ]
}
```

### `.env.example`
```env
DATABASE_URL="postgresql://user:password@ep-xxxxx.us-east-2.aws.neon.tech/neondb?sslmode=require"
LLM_PROVIDER="anthropic"
ANTHROPIC_API_KEY="sk-ant-..."
OPENAI_API_KEY="sk-..."
```

---

## 4. Modelo de Dados (PostgreSQL / Neon)
O banco já possui as seguintes tabelas criadas via `schema.sql`:

1. `cost_centers`: `id (SERIAL PK)`, `name (VARCHAR UNIQUE)`, `monthly_budget (NUMERIC(12,2))`, `created_at (TIMESTAMPTZ)`.
   - Valores iniciais: `'Operações & Logística'`, `'Tecnologia & Cloud'`, `'Administrativo & RH'`, `'Comercial & Marketing'`.
2. `transactions`: `id (SERIAL PK)`, `cost_center_id (INT FK -> cost_centers.id)`, `description (VARCHAR(255))`, `amount (NUMERIC(12,2))`, `transaction_type ('IN' | 'OUT')`, `occurred_at (DATE)`, `has_anomaly (BOOLEAN)`, `anomaly_reason (TEXT NULL)`, `status ('PENDING' | 'APPROVED')`, `created_at (TIMESTAMPTZ)`.
3. `ai_audit_logs`: `id (SERIAL PK)`, `raw_input (TEXT)`, `parsed_output (JSONB)`, `model_used (VARCHAR(60))`, `latency_ms (INTEGER)`, `created_at (TIMESTAMPTZ)`.

---

## 5. Contratos de API e Validação (`/api`)

### 5.1. `GET /api/dashboard`
Consulta o banco e retorna o estado consolidado para o painel:
- **Response `200 OK`:**
```json
{
  "summary": {
    "totalIn": 25000.00,
    "totalOut": 14320.50,
    "balance": 10679.50,
    "anomalyCount": 2
  },
  "costCenters": [
    {
      "id": 1,
      "name": "Operações & Logística",
      "monthlyBudget": 15000.00,
      "spent": 6200.00
    }
  ],
  "recentTransactions": [
    {
      "id": 10,
      "description": "AWS Cloud Services - Fatura Mensal",
      "amount": 1450.00,
      "transactionType": "OUT",
      "costCenterId": 2,
      "costCenterName": "Tecnologia & Cloud",
      "occurredAt": "2026-12-10",
      "hasAnomaly": false,
      "anomalyReason": null
    }
  ]
}
```

### 5.2. `POST /api/analyze`
Recebe texto bruto, classifica via LLM, valida com Zod, grava auditoria em `ai_audit_logs` e retorna os itens extraídos (sem gravar em `transactions` ainda).

- **Request Body:** `{ "rawText": "string (min 5 chars, max 15000 chars)" }`
- **Regras do Prompt de Auditoria para a LLM:**
  - Extrair cada lançamento financeiro presente no texto.
  - Normalizar valores monetários brasileiros (`R$ 1.250,90` -> `1250.90`).
  - Mapear `suggestedCostCenter` estritamente para um dos nomes existentes em `cost_centers` (buscar a lista atual no banco antes de montar o prompt).
  - Sinalizar `hasAnomaly: true` e preencher `anomalyReason` em português quando detectar:
    1. Lançamento aparentemente duplicado no mesmo lote (mesma descrição/valor);
    2. Descrição excessivamente vaga ou genérica (ex: `"PIX diverso"`, `"Despesa geral"`, `"Pagamento avulso"`);
    3. Valor muito discrepante ou suspeito frente ao padrão operacional.
- **Schema Zod de Saída (`AnalyzeResponseSchema`):**
```ts
const AnalyzedItemSchema = z.object({
  description: z.string().min(1),
  amount: z.number().positive(),
  transactionType: z.enum(['IN', 'OUT']),
  suggestedCostCenterId: z.number().int().nullable(),
  suggestedCostCenterName: z.string(),
  occurredAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  hasAnomaly: z.boolean(),
  anomalyReason: z.string().nullable(),
});
```
- **Persistência de Auditoria:** Inserir registro em `ai_audit_logs` contendo `raw_input`, `parsed_output` (JSON validado), `model_used` e `latency_ms` calculado via `Date.now()`.

### 5.3. `POST /api/transactions/batch`
Salva os itens revisados e aprovados pelo usuário na tabela `transactions`.
- **Request Body:** `{ "items": Array<AnalyzedItem> }` (validado com Zod, mínimo 1 item).
- **Comportamento:** Inserir todos os itens com `status = 'APPROVED'` dentro de uma transação SQL (`BEGIN` / `COMMIT`) ou batch parametrizado e retornar `{ "insertedCount": number }`.

---

## 6. Especificação do Frontend (Angular 21)

### 6.1. Diretrizes Visuais e UX
- **Tema:** Dark/Light limpo estilo fintech/SaaS moderno (alta legibilidade, contraste nítido, badges semânticos: verde para `IN`, neutro/vermelho suave para `OUT`, âmbar/vermelho com ícone de alerta para `hasAnomaly`).
- **Acesso Direto:** Sem tela de login bloqueante; abrir direto no workspace operacional.
- **Gerenciamento de Estado:** Usar `signal()` e `computed()` no `LedgerApiService` e nos componentes para atualizar KPIs e tabelas reativamente após aprovar um lote.

### 6.2. Seções da Interface
1. **Header & KPIs (`DashboardComponent`):**
   - 4 cards principais: **Entradas**, **Saídas**, **Saldo Operacional** e **Alertas de Auditoria**.
   - Barras de progresso de consumo por **Centro de Custo** (`spent` vs `monthlyBudget`).
2. **Área de Triagem Inteligente (`TriageComponent`):**
   - `<textarea>` ampla para colar linhas de extrato, notas fiscais ou CSV.
   - Botão **"Preencher Exemplo Real"**: preenche automaticamente 6 lançamentos realistas misturando entradas e saídas, incluindo **uma cobrança duplicada** e **um PIX sem descrição**, para demonstração imediata.
   - Botão **"Analisar com IA"** com estado de loading claro (`Analisando lançamentos...`).
3. **Mesa de Revisão — Human-in-the-Loop (`ReviewTableComponent`):**
   - Exibida assim que `/api/analyze` retorna itens.
   - Permite editar a descrição, ajustar o valor, trocar o **Centro de Custo** via `<select>` e remover linhas indesejadas.
   - Destaca visualmente as linhas com `hasAnomaly === true` exibindo o motivo (`anomalyReason`).
   - Botão **"Aprovar e Salvar no Banco"** que chama `POST /api/transactions/batch`, limpa a mesa de revisão e recarrega o `GET /api/dashboard`.
4. **Histórico de Lançamentos Aprovados:**
   - Tabela paginada ou filtrável por Centro de Custo e toggle **"Mostrar apenas anomalias"**.

---

## 7. Critérios de Qualidade e Segurança
- Nunca expor `DATABASE_URL` ou chaves de LLM no bundle do Angular.
- Sanitizar e validar todo payload de entrada nas rotas `/api/*` retornando `400 Bad Request` legível em caso de erro de schema.
- Garantir `npm run build` sem erros de TypeScript estrito (`strict: true`).