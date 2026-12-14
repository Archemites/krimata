\# SPEC.md — LedgerOps AI (Copiloto de Finanças \& Operações)



\## 1. Objetivo

Aplicação full-stack AI-Native para triagem, categorização e auditoria de lançamentos financeiros e operacionais a partir de texto não estruturado ou CSV.



\## 2. Stack Técnica

\- \*\*Frontend:\*\* Angular 21 (Standalone Components, Signals, Tailwind CSS ou CSS modular limpo).

\- \*\*Backend:\*\* TypeScript (Vercel Serverless Functions em `/api/\*`), validação de schema com `zod`.

\- \*\*Banco de Dados:\*\* PostgreSQL (Neon) utilizando driver `@neondatabase/serverless` ou `pg` com queries SQL parametrizadas (sem ORM pesado).

\- \*\*IA:\*\* API da Anthropic (Claude) ou OpenAI com saída estritamente estruturada em JSON.

\- \*\*Deploy:\*\* Vercel (Frontend + `/api`).



\## 3. Endpoints da API (`/api`)

\- `GET /api/dashboard`: Retorna totais (entradas, saídas, saldo, total de anomalias), gastos agrupados por `cost\_center` e lista das últimas transações.

\- `POST /api/analyze`: Recebe `{ rawText: string }`. Envia para a LLM classificar cada item identificando: `description`, `amount`, `transaction\_type` (`IN` | `OUT`), `suggested\_cost\_center`, `occurred\_at` (YYYY-MM-DD), `has\_anomaly` (boolean) e `anomaly\_reason` (string | null). Grava o log em `ai\_audit\_logs` e devolve o array validado via Zod sem salvar ainda em `transactions`.

\- `POST /api/transactions/batch`: Recebe a lista revisada pelo usuário no frontend e insere em lote na tabela `transactions`.



\## 4. Regras de UI/UX

\- \*\*Sem tela de login bloqueante:\*\* Abrir direto no workspace operacional.

\- \*\*Botão "Preencher Exemplo Real":\*\* Insere 6 linhas de lançamentos misturados (incluindo uma cobrança duplicada e um gasto fora do padrão) para testar o `/api/analyze` imediatamente.

\- \*\*Tabela de Revisão:\*\* Permite alterar o centro de custo via `<select>` e remover itens antes de confirmar o salvamento.

\- \*\*Estados claros:\*\* Loading explícito durante análise da IA e mensagens amigáveis em caso de falha na API.



\## 5. Ordem de Implementação

1\. Configurar estrutura Angular 21 + pasta `/api` configurada para Vercel + `.env.example`.

2\. Implementar conexão com PostgreSQL e endpoints `GET /api/dashboard` e `POST /api/transactions/batch`.

3\. Implementar `POST /api/analyze` com validação Zod e fallback seguro.

4\. Construir as 3 visões no Angular usando Signals para estado reativo.

