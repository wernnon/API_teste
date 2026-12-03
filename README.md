# API de Pagamentos (Node.js + TypeScript + Fastify + Prisma)

API RESTful de processamento de pagamentos construída em arquitetura em camadas com **Node.js**, **TypeScript** (tipagem estrita), **Fastify**, **Zod** (`fastify-type-provider-zod`), **Prisma ORM**, **PostgreSQL**, autenticação **JWT**, integração com o gateway **Pagsmile (Sandbox)**, webhooks idempotentes e documentação interativa via **Swagger UI** e **Scalar**.

---

## Visão Geral e Arquitetura

A aplicação foi estruturada seguindo o padrão de **Arquitetura em Camadas** com separação clara de responsabilidades:

- **`src/routes/`**: Definição dos endpoints HTTP, middlewares de autenticação/autorização e metadados OpenAPI 3.0.
- **`src/controllers/`**: Recebimento de requisições tipadas pelo Zod Type Provider e formatação das respostas HTTP.
- **`src/services/`**: Regras de negócio, validações de domínio, hashing de senhas, orquestração do ciclo de vida das transações e controle de idempotência em webhooks.
- **`src/repositories/`**: Isolamento do acesso ao banco de dados via **Repository Pattern** sobre o Prisma ORM (facilitando mocks e testes unitários).
- **`src/integrations/`**: Cliente desacoplado (`PagsmileGatewayClient`) para comunicação HTTP com o ambiente Sandbox do gateway Pagsmile.
- **`src/schemas/`**: Contratos de validação e serialização em **Zod**.
- **`src/errors/` & `src/utils/`**: Hierarquia de erros operacionais (`AppError`), handler global de exceções (`errorHandler`) e middlewares JWT (`authenticate`, `authorizeRoles`).

### Principais Diferenciais

- **Tipagem estrita de ponta a ponta:** `strict: true`, `noImplicitAny: true` e inferência automática de schemas Zod no Fastify.
- **Autenticação e RBAC com JWT:** Registro público (`USER`), criação administrativa (`ADMIN`), login com `bcryptjs` (custo 10) e proteção de rotas.
- **Webhooks Assíncronos Idempotentes:** Atualização atômica em banco (`prisma.$transaction`) com verificação prévia de estado e registro de `event_id` processados, evitando duplicidade ou regressão de estado.
- **Execução 100% Containerizada:** `Dockerfile` multi-stage com usuário não-root e `docker-compose.yml` com healthchecks e aplicação automática de migrations.

---

## Guia de Instalação e Execução

### Opção 1: Execução 100% via Docker Compose (Recomendada)

Não é necessário instalar Node.js ou PostgreSQL localmente. Na raiz do repositório clonado:

```bash
docker compose up --build -d
```

Esse comando irá:
1. Subir o container PostgreSQL 16 (`payment-api-postgres`) e aguardar o healthcheck ficar saudável.
2. Construir a imagem multi-stage da API (`payment-api-app`), aplicar automaticamente as migrations (`npx prisma migrate deploy`) e iniciar o servidor na porta `3333`.

Para acompanhar os logs ou verificar o status:

```bash
docker compose ps
docker compose logs -f api
```

Para encerrar e remover volumes:

```bash
docker compose down -v
```

### Opção 2: Execução Local para Desenvolvimento

Pré-requisitos: **Node.js 22+**, **npm** e **Docker** (para o banco PostgreSQL).

1. Instale as dependências:

   ```bash
   npm install
   ```

2. Configure o arquivo de ambiente a partir do template:

   ```bash
   cp .env.example .env
   ```

   > Ajuste `JWT_SECRET` e, caso possua credenciais reais da Pagsmile Sandbox, preencha `PAGSMILE_APP_ID`, `PAGSMILE_SECURITY_KEY` e defina `PAGSMILE_SANDBOX_SIMULATION="false"`.

3. Suba o banco PostgreSQL via Docker Compose:

   ```bash
   docker compose up -d postgres
   ```

4. Aplique as migrations e gere o Prisma Client:

   ```bash
   npx prisma migrate deploy
   npx prisma generate
   ```

5. Inicie a API em modo desenvolvimento:

   ```bash
   npm run dev
   ```

---

## Configuração de Ambiente (`.env.example`)

| Variável | Descrição | Valor Padrão / Exemplo |
| :--- | :--- | :--- |
| `PORT` | Porta HTTP exposta pela API | `3333` |
| `HOST` | Interface de escuta do servidor | `0.0.0.0` |
| `NODE_ENV` | Ambiente de execução (`development`, `production`, `test`) | `development` |
| `POSTGRES_USER` | Usuário do PostgreSQL no Docker Compose | `postgres` |
| `POSTGRES_PASSWORD` | Senha do PostgreSQL no Docker Compose | `postgres` |
| `POSTGRES_DB` | Nome do banco de dados | `payments_db` |
| `POSTGRES_PORT` | Porta mapeada no host para o PostgreSQL (evita conflito com Postgres local na `5432`) | `5433` |
| `DATABASE_URL` | String de conexão utilizada pelo Prisma ORM | `postgresql://postgres:postgres@localhost:5433/payments_db?schema=public` |
| `JWT_SECRET` | Segredo utilizado na assinatura dos tokens JWT | *Definir via `.env` (obrigatório)* |
| `JWT_EXPIRES_IN` | Tempo de expiração do token JWT | `1d` |
| `PAGSMILE_BASE_URL` | URL base da API Sandbox da Pagsmile | `https://gateway-test.pagsmile.com` |
| `PAGSMILE_APP_ID` | `app_id` fornecido pelo painel Sandbox da Pagsmile | *(vazio no template)* |
| `PAGSMILE_SECURITY_KEY` | Chave de segurança Sandbox da Pagsmile | *(vazio no template)* |
| `PAGSMILE_NOTIFY_URL` | URL de callback enviada ao gateway para recebimento de webhooks | `http://localhost:3333/api/webhooks/payment` |
| `PAGSMILE_SANDBOX_SIMULATION` | Ativa simulação local do contrato Pagsmile quando não há chaves reais configuradas | `true` |
| `WEBHOOK_SECRET` | Segredo opcional validado via header `x-webhook-secret` no endpoint de webhook | *(opcional / vazio)* |

---

## Fluxo de Integração de Pagamentos (Pagsmile Sandbox)

O gateway adotado é a **Pagsmile Sandbox** (`https://gateway-test.pagsmile.com`), com suporte aos métodos `PIX`, `CREDIT_CARD` e `BOLETO`.

### Ciclo de Vida das Transações

1. **`POST /api/auth/register` e `POST /api/auth/login`:** Criação de conta padrão (`USER`) e obtenção do token JWT Bearer.
2. **`POST /api/payments`:**
   - Valida o pedido e os dados do pagador (`CPF` com 11 dígitos ou `CNPJ` com 14 dígitos) e exige valor inteiro positivo em centavos.
   - Persiste a transação localmente com status inicial **`PENDING`**.
   - Invoca o adaptador `PagsmileGatewayClient` (`POST /trade/pay`).
   - Em caso de sucesso, atualiza o registro local com `gateway_transaction_id` e os dados de retorno (como `qr_code` PIX ou `digitable_line` de boleto) em `dados_resposta`.
   - Em caso de rejeição (`422`) ou falha de rede/autenticação (`502`), registra os detalhes da falha, atualiza a transação para **`FAILED`** e retorna erro semântico sem interromper o servidor.
3. **`GET /api/payments/:id` e `GET /api/payments`:** Consulta por ID (com sincronização sob demanda junto ao gateway enquanto estiver `PENDING`) e listagem paginada com filtros por `status` e `pedido_id`.
4. **`POST /api/webhooks/payment`:** Recebe eventos assíncronos (`PAID`, `FAILED`, `REFUNDED`). Caso a transação já esteja no estado alvo, em estado terminal incompatível ou o `event_id` já tenha sido processado, responde `200 OK` (`idempotent: true`) sem alterar o registro.

### Dados de Teste em Sandbox (Pagsmile Brasil)

Para testar criações de pagamento via Swagger ou cURL, utilize dados fictícios compatíveis com os validadores do Pagsmile:
- **CPF:** `11032341882`
- **Telefone:** `5511987654321`
- **Valor (em centavos):** `15000` (equivalente a R\$ 150,00)

> **Modo Real vs. Simulação:** Quando `PAGSMILE_SANDBOX_SIMULATION="true"` (padrão no Docker Compose), o adaptador simula o retorno Sandbox do Pagsmile para permitir testes ponta a ponta sem credenciais externas. Ao definir `PAGSMILE_SANDBOX_SIMULATION="false"` com `PAGSMILE_APP_ID` e `PAGSMILE_SECURITY_KEY` válidos, todas as chamadas são disparadas diretamente para `https://gateway-test.pagsmile.com`.

---

## Documentação Interativa da API

Com a aplicação em execução, acesse:

- **Swagger UI:** `http://localhost:3333/docs`
- **Scalar API Reference:** `http://localhost:3333/reference`
- **Especificação OpenAPI 3.0 (JSON):** `http://localhost:3333/docs/json`

### Principais Endpoints

| Método | Rota | Autenticação | Descrição |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Pública | Verificação de saúde (`liveness` / `readiness`) |
| `POST` | `/api/auth/register` | Pública | Cadastro de usuário com perfil `USER` |
| `POST` | `/api/auth/login` | Pública | Autenticação e emissão de token JWT |
| `POST` | `/api/users` | JWT (`ADMIN`) | Criação administrativa de usuário (`ADMIN` ou `USER`) |
| `GET` | `/api/users` | JWT | Listagem paginada de usuários com busca textual |
| `POST` | `/api/payments` | JWT | Criação de transação de pagamento e envio ao gateway |
| `GET` | `/api/payments` | JWT | Histórico paginado de transações com filtros |
| `GET` | `/api/payments/:id` | JWT | Consulta detalhada com sincronização sob demanda |
| `POST` | `/api/webhooks/payment` | Pública (ou `x-webhook-secret`) | Processamento idempotente de notificações do gateway |

---

## Testes Automatizados e Verificações

Execute a suíte completa (testes unitários da camada de serviços + testes de integração dos contratos HTTP com Vitest):

```bash
npm test
```

Outros comandos úteis de verificação:

```bash
npm run typecheck   # Verificação estática TypeScript (tsc --noEmit)
npm run build       # Compilação de produção em dist/
```

---

## Transparência sobre o Uso de Inteligência Artificial

Em conformidade com as diretrizes de transparência do desafio técnico, declara-se que a ferramenta **Antigravity** (assistente de engenharia baseado em IA) foi utilizada como apoio ao desenvolvimento nas seguintes etapas:

- **Estruturação Arquitetural:** Organização do projeto em camadas (`routes`, `controllers`, `services`, `repositories`, `integrations`, `schemas`), configuração de tipagem estrita em TypeScript e padronização do tratamento global de erros (`AppError`).
- **Implementação Assistida e Templates:** Geração inicial dos esquemas Zod integrados ao Fastify/OpenAPI, configuração do Prisma ORM, esboço do adaptador de integração com o gateway Pagsmile Sandbox e arquivos de containerização (`Dockerfile` multi-stage e `docker-compose.yml`).
- **Testes e Documentação:** Estruturação da suíte de testes unitários e de integração com Vitest e elaboração da documentação técnica no `README.md`.

Todo o código gerado foi rigorosamente revisado, adaptado, executado e validado pelo desenvolvedor por meio de **Quality Gates** em cada fase — incluindo checagem estática de tipos (`tsc --noEmit`), execução de migrations em PostgreSQL real, testes de carga e falha simulada do gateway, verificação de idempotência de webhooks no banco, inspeção da especificação OpenAPI e validação de build e subida limpa em container Docker.
