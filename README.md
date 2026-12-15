# KrimataOps AI (`krimata`)

Aplicação full-stack AI-Native para triagem, categorização e auditoria de lançamentos financeiros e operacionais a partir de texto não estruturado ou CSV.

## Stack Técnica

- **Frontend:** Angular 21 (Standalone Components, Signals, CSS modular)
- **Backend:** TypeScript (Vercel Serverless Functions em `/api/*`), validação com `zod`
- **Banco de Dados:** PostgreSQL ([Neon](https://neon.tech)) com queries SQL parametrizadas
- **IA:** Anthropic (Claude) ou OpenAI com saída estruturada em JSON
- **Deploy:** Vercel (Frontend + `/api`)

## Estrutura do Projeto

```text
├── api/
│   ├── dashboard.ts              # GET /api/dashboard
│   ├── analyze.ts                # POST /api/analyze
│   └── transactions/
│       └── batch.ts              # POST /api/transactions/batch
├── src/                          # Aplicação Angular 21
├── .env.example                  # Modelo de variáveis de ambiente
├── SPEC.md                       # Especificação do projeto
├── tsconfig.api.json             # TypeScript config para /api
└── vercel.json                   # Configuração de build e rotas da Vercel
```

## Configuração Local

1. Instale as dependências:
   ```bash
   npm install
   ```

2. Copie o arquivo de variáveis de ambiente e preencha os valores:
   ```bash
   cp .env.example .env
   ```

3. Inicie o servidor de desenvolvimento Angular:
   ```bash
   npm start
   ```

## Scripts Disponíveis

- `npm start`: inicia o servidor de desenvolvimento (`http://localhost:4200`)
- `npm run build`: compila a aplicação Angular para produção (`dist/krimataops-ai/browser`)
- `npm run typecheck:api`: verifica a tipagem TypeScript das funções em `/api`
- `npm test`: executa os testes unitários com Vitest

## Endpoints da API (`/api`)

- `GET /api/dashboard`: retorna totais financeiros, gastos agrupados por `cost_center` e últimas transações.
- `POST /api/analyze`: recebe `{ rawText: string }`, classifica os lançamentos via LLM, registra auditoria em `ai_audit_logs` e retorna os itens validados.
- `POST /api/transactions/batch`: recebe a lista revisada pelo usuário e persiste em lote na tabela `transactions`.
