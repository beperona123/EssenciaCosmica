import { buildComponentSchemas } from './schemas';
import type { HttpMethod } from './routeDiscovery';

type SecurityKey =
  | 'public'
  | 'customer'
  | 'admin'
  | 'adminOrDev'
  | 'cron'
  | 'abacatepayWebhook'
  | 'superfreteWebhook';

interface RouteSpecInput {
  readonly path: string;
  readonly method: HttpMethod;
  readonly tag: string;
  readonly summary: string;
  readonly description?: string;
  readonly security: SecurityKey;
  readonly pathParams?: readonly string[];
  readonly queryParams?: readonly { name: string; description: string; required?: boolean; type?: string }[];
  readonly requestBodyRef?: string;
  readonly requestContentType?: string;
  readonly successStatus?: string;
  readonly successDescription?: string;
  readonly successSchemaRef?: string;
  readonly successContentType?: string;
  readonly extraStatuses?: Record<string, string>;
}

const SECURITY_MAP: Record<SecurityKey, Record<string, string[]>[]> = {
  public: [],
  customer: [{ customerCookieAuth: [] }],
  admin: [{ adminCookieAuth: [] }],
  adminOrDev: [{ adminCookieAuth: [] }],
  cron: [{ cronSecretAuth: [] }],
  abacatepayWebhook: [{ abacatepayWebhookSignature: [] }],
  superfreteWebhook: [{ superfreteWebhookSecret: [] }],
};

const JSON_ERR_REF = { $ref: '#/components/schemas/ErrorResponse' };

function buildOperation(spec: RouteSpecInput): Record<string, unknown> {
  const parameters: Record<string, unknown>[] = [];

  for (const param of spec.pathParams ?? []) {
    parameters.push({
      name: param,
      in: 'path',
      required: true,
      description: `Identificador \`${param}\` do recurso.`,
      schema: { type: 'string' },
    });
  }

  for (const q of spec.queryParams ?? []) {
    parameters.push({
      name: q.name,
      in: 'query',
      required: q.required ?? false,
      description: q.description,
      schema: { type: q.type ?? 'string' },
    });
  }

  const successStatus = spec.successStatus ?? '200';
  const successContentType = spec.successContentType ?? 'application/json';
  const responses: Record<string, unknown> = {
    [successStatus]: {
      description: spec.successDescription ?? 'Operação concluída com sucesso.',
      ...(successStatus === '302' || successStatus === '307'
        ? {}
        : {
            content: {
              [successContentType]: {
                schema:
                  successContentType === 'application/json'
                    ? { $ref: `#/components/schemas/${spec.successSchemaRef ?? 'GenericOk'}` }
                    : { type: 'string', format: successContentType === 'application/pdf' ? 'binary' : undefined },
              },
            },
          }),
    },
    '400': {
      description: 'Requisição inválida ou falha de validação Zod.',
      content: { 'application/json': { schema: JSON_ERR_REF } },
    },
  };

  if (spec.security === 'customer' || spec.security === 'admin' || spec.security === 'adminOrDev') {
    responses['401'] = {
      description: 'Sessão ausente, expirada ou inválida.',
      content: { 'application/json': { schema: JSON_ERR_REF } },
    };
  }
  if (spec.security === 'admin' || spec.security === 'adminOrDev') {
    responses['403'] = {
      description: 'Acesso negado (perfil não administrador ou IP fora da allowlist).',
      content: { 'application/json': { schema: JSON_ERR_REF } },
    };
  }
  if (spec.security === 'cron' || spec.security === 'abacatepayWebhook' || spec.security === 'superfreteWebhook') {
    responses['401'] = {
      description: 'Segredo ou assinatura do chamador inválido.',
      content: { 'application/json': { schema: JSON_ERR_REF } },
    };
  }

  for (const [code, desc] of Object.entries(spec.extraStatuses ?? {})) {
    responses[code] = {
      description: desc,
      content: { 'application/json': { schema: JSON_ERR_REF } },
    };
  }

  const op: Record<string, unknown> = {
    tags: [spec.tag],
    summary: spec.summary,
    ...(spec.description ? { description: spec.description } : {}),
    security: SECURITY_MAP[spec.security],
    ...(parameters.length > 0 ? { parameters } : {}),
    responses,
  };

  if (spec.requestBodyRef || spec.requestContentType) {
    const contentType = spec.requestContentType ?? 'application/json';
    op.requestBody = {
      required: true,
      content: {
        [contentType]: {
          schema:
            contentType === 'multipart/form-data'
              ? { type: 'object', properties: { file: { type: 'string', format: 'binary' } } }
              : { $ref: `#/components/schemas/${spec.requestBodyRef}` },
        },
      },
    };
  }

  return op;
}

const PAGINATION_PARAMS = [
  { name: 'page', description: 'Número da página (padrão 1).', type: 'integer' },
  { name: 'limit', description: 'Itens por página (padrão 20, máximo 100).', type: 'integer' },
] as const;

const ROUTE_SPECS: readonly RouteSpecInput[] = [
  // --- Documentação / Meta ---
  {
    path: '/api/openapi.json',
    method: 'get',
    tag: 'Sistema e Saúde',
    summary: 'Retorna o contrato OpenAPI 3.1 em JSON',
    description: 'Acessível em APP_ENV=dev ou mediante sessão administrativa válida (requireAdmin). Nunca exposto anonimamente em produção.',
    security: 'adminOrDev',
  },

  // --- Saúde e Observabilidade ---
  {
    path: '/api/health/live',
    method: 'get',
    tag: 'Sistema e Saúde',
    summary: 'Liveness probe da aplicação',
    security: 'public',
    successSchemaRef: 'HealthResponse',
  },
  {
    path: '/api/health/ready',
    method: 'get',
    tag: 'Sistema e Saúde',
    summary: 'Readiness probe (PostgreSQL, migrações e Redis)',
    security: 'public',
    successSchemaRef: 'HealthResponse',
    extraStatuses: { '503': 'Dependência crítica indisponível ou migração pendente.' },
  },
  {
    path: '/api/monitoring/config',
    method: 'get',
    tag: 'Sistema e Saúde',
    summary: 'Retorna configuração pública de monitoramento (Sentry DSN sanitizado)',
    security: 'public',
  },
  {
    path: '/api/store/status',
    method: 'get',
    tag: 'Loja e Catálogo',
    summary: 'Consulta se a loja está lançada ao público ou em modo Em Breve',
    security: 'public',
  },
  {
    path: '/api/remote-preview/unlock',
    method: 'post',
    tag: 'Sistema e Saúde',
    summary: 'Desbloqueia sessão de preview remoto com passcode',
    security: 'public',
    requestBodyRef: 'RemotePreviewUnlockRequest',
    extraStatuses: { '401': 'Passcode inválido.', '404': 'Modo remote-preview desativado.' },
  },

  // --- Catálogo, Carrinho e Frete ---
  {
    path: '/api/products',
    method: 'get',
    tag: 'Loja e Catálogo',
    summary: 'Lista produtos ativos do storefront',
    security: 'public',
    queryParams: [
      { name: 'q', description: 'Filtro textual por nome ou categoria.' },
      { name: 'category', description: 'Slug ou identificador da categoria.' },
    ],
  },
  {
    path: '/api/products/{ref}',
    method: 'get',
    tag: 'Loja e Catálogo',
    summary: 'Obtém detalhes públicos de um produto por slug ou ID',
    security: 'public',
    pathParams: ['ref'],
    extraStatuses: { '404': 'Produto não encontrado.' },
  },
  {
    path: '/api/cart/reservations',
    method: 'get',
    tag: 'Carrinho e Frete',
    summary: 'Consulta reservas temporárias de estoque do carrinho atual (Redis)',
    security: 'public',
  },
  {
    path: '/api/cart/reservations',
    method: 'put',
    tag: 'Carrinho e Frete',
    summary: 'Cria ou atualiza reservas temporárias de estoque no Redis',
    security: 'public',
    requestBodyRef: 'CartReservationRequest',
    extraStatuses: { '409': 'Estoque insuficiente para um ou mais itens.' },
  },
  {
    path: '/api/shipping/quote',
    method: 'post',
    tag: 'Carrinho e Frete',
    summary: 'Calcula cotação de frete (SuperFrete com fallback por UF)',
    security: 'public',
    requestBodyRef: 'ShippingQuoteRequest',
    extraStatuses: { '429': 'Limite de requisições excedido.' },
  },

  // --- Autenticação do Cliente ---
  {
    path: '/api/auth/login',
    method: 'post',
    tag: 'Autenticação',
    summary: 'Autentica cliente com e-mail e senha (define cookies HttpOnly)',
    security: 'public',
    requestBodyRef: 'LoginRequest',
    extraStatuses: { '401': 'Credenciais inválidas.', '429': 'Muitas tentativas.' },
  },
  {
    path: '/api/auth/logout',
    method: 'post',
    tag: 'Autenticação',
    summary: 'Encerra sessão do cliente e revoga refresh token',
    security: 'public',
  },
  {
    path: '/api/auth/refresh',
    method: 'post',
    tag: 'Autenticação',
    summary: 'Rotaciona access e refresh token do cliente',
    security: 'public',
    extraStatuses: { '401': 'Refresh token inválido ou expirado.' },
  },
  {
    path: '/api/auth/register-otp',
    method: 'post',
    tag: 'Autenticação',
    summary: 'Envia código OTP de 6 dígitos para verificação de cadastro',
    security: 'public',
    requestBodyRef: 'OtpRequest',
    extraStatuses: { '409': 'E-mail já cadastrado.', '429': 'Limite de envio excedido.' },
  },
  {
    path: '/api/auth/verify-otp',
    method: 'post',
    tag: 'Autenticação',
    summary: 'Valida código OTP de cadastro e emite token temporário de registro',
    security: 'public',
    requestBodyRef: 'OtpVerifyRequest',
    extraStatuses: { '400': 'Código inválido ou expirado (OTP_EXPIRED).', '429': 'Limite de tentativas excedido.' },
  },
  {
    path: '/api/auth/register',
    method: 'post',
    tag: 'Autenticação',
    summary: 'Conclui cadastro do cliente com dados pessoais e endereço',
    security: 'public',
    requestBodyRef: 'RegisterRequest',
    successStatus: '201',
    successDescription: 'Conta criada e sessão iniciada.',
    extraStatuses: { '409': 'E-mail ou CPF já cadastrado.' },
  },
  {
    path: '/api/auth/reset-otp',
    method: 'post',
    tag: 'Autenticação',
    summary: 'Solicita código OTP para redefinição de senha',
    security: 'public',
    requestBodyRef: 'OtpRequest',
    extraStatuses: { '429': 'Limite de envio excedido.' },
  },
  {
    path: '/api/auth/reset-verify',
    method: 'post',
    tag: 'Autenticação',
    summary: 'Valida OTP de redefinição de senha e emite token de troca',
    security: 'public',
    requestBodyRef: 'OtpVerifyRequest',
  },
  {
    path: '/api/auth/reset-password',
    method: 'post',
    tag: 'Autenticação',
    summary: 'Redefine a senha do cliente usando o token validado',
    security: 'public',
    requestBodyRef: 'ResetPasswordRequest',
  },
  {
    path: '/api/auth/google',
    method: 'get',
    tag: 'Autenticação',
    summary: 'Inicia fluxo OAuth 2.0 com Google (redirecionamento)',
    security: 'public',
    successStatus: '307',
    successDescription: 'Redireciona para o consentimento OAuth do Google.',
  },
  {
    path: '/api/auth/google/callback',
    method: 'get',
    tag: 'Autenticação',
    summary: 'Callback OAuth 2.0 do Google (cria sessão ou redireciona para completar perfil)',
    security: 'public',
    queryParams: [
      { name: 'code', description: 'Código de autorização retornado pelo Google.' },
      { name: 'state', description: 'Token anti-CSRF de estado OAuth.' },
    ],
    successStatus: '302',
    successDescription: 'Redireciona para a loja ou /completar-perfil.',
  },

  // --- Pedidos e Pagamentos do Cliente ---
  {
    path: '/api/orders/quote',
    method: 'post',
    tag: 'Pedidos e Pix',
    summary: 'Simula totais do pedido no servidor (itens, cupons e frete)',
    security: 'customer',
    requestBodyRef: 'OrderQuoteRequest',
  },
  {
    path: '/api/orders',
    method: 'get',
    tag: 'Pedidos e Pix',
    summary: 'Lista pedidos do cliente autenticado (paginado)',
    security: 'customer',
    queryParams: PAGINATION_PARAMS,
    successSchemaRef: 'PaginatedResponse',
  },
  {
    path: '/api/orders',
    method: 'post',
    tag: 'Pedidos e Pix',
    summary: 'Cria pedido com recálculo server-side, reserva de estoque e idempotência',
    security: 'customer',
    requestBodyRef: 'CreateOrderRequest',
    successStatus: '201',
    successDescription: 'Pedido criado em AWAITING_PAYMENT.',
    extraStatuses: { '409': 'Preço divergente (PRICE_CHANGED) ou estoque insuficiente.', '429': 'Rate limit excedido.' },
  },
  {
    path: '/api/orders/{id}',
    method: 'get',
    tag: 'Pedidos e Pix',
    summary: 'Obtém detalhes completos de um pedido do cliente autenticado',
    security: 'customer',
    pathParams: ['id'],
    extraStatuses: { '404': 'Pedido não encontrado.' },
  },
  {
    path: '/api/orders/{id}/cancel',
    method: 'post',
    tag: 'Pedidos e Pix',
    summary: 'Cancela pedido do cliente quando elegível',
    security: 'customer',
    pathParams: ['id'],
    extraStatuses: { '404': 'Pedido não encontrado.', '409': 'Status atual não permite cancelamento.' },
  },
  {
    path: '/api/orders/{id}/pix',
    method: 'post',
    tag: 'Pedidos e Pix',
    summary: 'Gera ou recupera cobrança Pix (QR Code e copia-e-cola) via AbacatePay',
    security: 'customer',
    pathParams: ['id'],
    extraStatuses: { '404': 'Pedido não encontrado.', '409': 'Pedido não está aguardando pagamento.' },
  },
  {
    path: '/api/orders/{id}/pix/simulate',
    method: 'post',
    tag: 'Pedidos e Pix',
    summary: 'Simula pagamento Pix no sandbox da AbacatePay (bloqueado em produção)',
    security: 'customer',
    pathParams: ['id'],
    successStatus: '202',
    successDescription: 'Simulação enviada ao sandbox; confirmação ocorre via webhook.',
    extraStatuses: { '403': 'Bloqueado em APP_ENV=production.', '404': 'Pedido ou cobrança não encontrada.' },
  },
  {
    path: '/api/orders/{id}/danfe',
    method: 'get',
    tag: 'Pedidos e Pix',
    summary: 'Baixa o PDF da DANFE da NF-e autorizada do pedido',
    security: 'customer',
    pathParams: ['id'],
    successContentType: 'application/pdf',
    extraStatuses: { '404': 'Pedido ou DANFE indisponível.' },
  },
  {
    path: '/api/orders/{id}/xml',
    method: 'get',
    tag: 'Pedidos e Pix',
    summary: 'Baixa o XML autorizado da NF-e do pedido',
    security: 'customer',
    pathParams: ['id'],
    successContentType: 'application/xml',
    extraStatuses: { '404': 'Pedido ou XML indisponível.' },
  },

  // --- Webhooks e Crons ---
  {
    path: '/api/webhooks/payment-confirmation',
    method: 'post',
    tag: 'Webhooks e Crons',
    summary: 'Recebe confirmação idempotente de pagamento Pix da AbacatePay',
    security: 'abacatepayWebhook',
    queryParams: [{ name: 'webhookSecret', description: 'Segredo de webhook configurado na AbacatePay.', required: true }],
  },
  {
    path: '/api/webhooks/superfrete',
    method: 'post',
    tag: 'Webhooks e Crons',
    summary: 'Recebe eventos de rastreamento de envio da SuperFrete',
    security: 'superfreteWebhook',
  },
  {
    path: '/api/cron/batch-launch-sweep',
    method: 'get',
    tag: 'Webhooks e Crons',
    summary: 'Promove lotes agendados (PRE_SALE -> ACTIVE) no horário de lançamento',
    security: 'cron',
  },
  {
    path: '/api/cron/nfe-reconcile',
    method: 'get',
    tag: 'Webhooks e Crons',
    summary: 'Reconcilia NF-es pendentes ou presas na SEFAZ/Dados Jah',
    security: 'cron',
  },
  {
    path: '/api/cron/shipment-reconcile',
    method: 'get',
    tag: 'Webhooks e Crons',
    summary: 'Reconcilia status de rastreamento de envios na SuperFrete',
    security: 'cron',
  },
  {
    path: '/api/cron/session-cleanup',
    method: 'get',
    tag: 'Webhooks e Crons',
    summary: 'Remove sessões e registros transitórios expirados',
    security: 'cron',
  },

  // --- Admin: Autenticação (MFA) ---
  {
    path: '/api/admin/auth/request-otp',
    method: 'post',
    tag: 'Admin — Autenticação',
    summary: 'Valida credenciais do administrador e envia código OTP de MFA por e-mail',
    security: 'public',
    requestBodyRef: 'AdminRequestOtpRequest',
    extraStatuses: { '401': 'Credenciais inválidas.', '403': 'IP fora da allowlist.', '429': 'Muitas tentativas.' },
  },
  {
    path: '/api/admin/auth/verify-otp',
    method: 'post',
    tag: 'Admin — Autenticação',
    summary: 'Valida código OTP de MFA e inicia sessão administrativa',
    security: 'public',
    requestBodyRef: 'AdminVerifyOtpRequest',
    extraStatuses: { '401': 'Código inválido ou expirado.', '403': 'IP fora da allowlist.' },
  },
  {
    path: '/api/admin/auth/refresh',
    method: 'post',
    tag: 'Admin — Autenticação',
    summary: 'Rotaciona access e refresh token da sessão administrativa',
    security: 'public',
    extraStatuses: { '401': 'Refresh token admin inválido.' },
  },
  {
    path: '/api/admin/auth/logout',
    method: 'post',
    tag: 'Admin — Autenticação',
    summary: 'Encerra sessão administrativa e revoga refresh token',
    security: 'public',
  },

  // --- Admin: Dashboard, Monitoramento, Config e Loja ---
  {
    path: '/api/admin/dashboard',
    method: 'get',
    tag: 'Admin — Operação',
    summary: 'Retorna métricas de período, alertas e pedidos recentes do painel',
    security: 'admin',
    queryParams: [{ name: 'days', description: 'Janela de dias para métricas (ex.: 7, 30).' }],
  },
  {
    path: '/api/admin/monitoring/sentry-check',
    method: 'get',
    tag: 'Admin — Operação',
    summary: 'Dispara evento de teste (check:true) para validar integração com Sentry',
    security: 'admin',
    queryParams: [{ name: 'kind', description: 'Tipo do teste: exception ou message.' }],
  },
  {
    path: '/api/admin/config',
    method: 'get',
    tag: 'Admin — Operação',
    summary: 'Lê configuração fiscal e logística da loja (StoreConfig)',
    security: 'admin',
  },
  {
    path: '/api/admin/config',
    method: 'patch',
    tag: 'Admin — Operação',
    summary: 'Atualiza configuração fiscal e logística da loja (StoreConfig)',
    security: 'admin',
    requestBodyRef: 'StoreConfigUpdateRequest',
  },
  {
    path: '/api/admin/store/launch',
    method: 'get',
    tag: 'Admin — Operação',
    summary: 'Consulta prontidão de pré-lançamento e status público da loja',
    security: 'admin',
  },
  {
    path: '/api/admin/store/launch',
    method: 'post',
    tag: 'Admin — Operação',
    summary: 'Ativa ou reverte o lançamento público da loja',
    security: 'admin',
    extraStatuses: { '409': 'Critérios obrigatórios de pré-lançamento não atendidos.' },
  },
  {
    path: '/api/admin/tasks',
    method: 'get',
    tag: 'Admin — Operação',
    summary: 'Lista tarefas operacionais pendentes/resolvidas do admin',
    security: 'admin',
    queryParams: PAGINATION_PARAMS,
    successSchemaRef: 'PaginatedResponse',
  },
  {
    path: '/api/admin/tasks/{id}',
    method: 'patch',
    tag: 'Admin — Operação',
    summary: 'Atualiza status ou notas de uma tarefa operacional',
    security: 'admin',
    pathParams: ['id'],
    extraStatuses: { '404': 'Tarefa não encontrada.' },
  },
  {
    path: '/api/admin/users',
    method: 'get',
    tag: 'Admin — Operação',
    summary: 'Lista clientes cadastrados (paginado e filtrável)',
    security: 'admin',
    queryParams: [...PAGINATION_PARAMS, { name: 'q', description: 'Filtro por nome ou e-mail.' }],
    successSchemaRef: 'PaginatedResponse',
  },
  {
    path: '/api/admin/users/{id}',
    method: 'get',
    tag: 'Admin — Operação',
    summary: 'Obtém detalhes, endereços e histórico de pedidos de um cliente',
    security: 'admin',
    pathParams: ['id'],
    extraStatuses: { '404': 'Usuário não encontrado.' },
  },

  // --- Admin: Produtos, Categorias, Mídia, Lotes e Promoções ---
  {
    path: '/api/admin/products',
    method: 'get',
    tag: 'Admin — Catálogo',
    summary: 'Lista produtos do catálogo administrativo (paginado e filtrável)',
    security: 'admin',
    queryParams: [...PAGINATION_PARAMS, { name: 'q', description: 'Filtro por nome do produto ou categoria.' }],
    successSchemaRef: 'PaginatedResponse',
  },
  {
    path: '/api/admin/products',
    method: 'post',
    tag: 'Admin — Catálogo',
    summary: 'Cria novo produto no catálogo',
    security: 'admin',
    requestBodyRef: 'ProductCreateRequest',
    successStatus: '201',
  },
  {
    path: '/api/admin/products/{id}',
    method: 'get',
    tag: 'Admin — Catálogo',
    summary: 'Obtém detalhes completos de um produto',
    security: 'admin',
    pathParams: ['id'],
    extraStatuses: { '404': 'Produto não encontrado.' },
  },
  {
    path: '/api/admin/products/{id}',
    method: 'patch',
    tag: 'Admin — Catálogo',
    summary: 'Atualiza dados descritivos, físicos ou fiscais de um produto',
    security: 'admin',
    pathParams: ['id'],
    requestBodyRef: 'ProductUpdateRequest',
    extraStatuses: { '404': 'Produto não encontrado.' },
  },
  {
    path: '/api/admin/products/{id}',
    method: 'delete',
    tag: 'Admin — Catálogo',
    summary: 'Remove produto quando não possui pedidos vinculados',
    security: 'admin',
    pathParams: ['id'],
    extraStatuses: { '404': 'Produto não encontrado.', '409': 'Produto possui vínculos ativos.' },
  },
  {
    path: '/api/admin/products/{id}/media',
    method: 'get',
    tag: 'Admin — Catálogo',
    summary: 'Lista mídias cadastradas para o produto',
    security: 'admin',
    pathParams: ['id'],
  },
  {
    path: '/api/admin/products/{id}/media',
    method: 'post',
    tag: 'Admin — Catálogo',
    summary: 'Registra nova mídia associada ao produto',
    security: 'admin',
    pathParams: ['id'],
    requestBodyRef: 'ProductMediaCreateRequest',
    successStatus: '201',
  },
  {
    path: '/api/admin/products/{id}/media/upload',
    method: 'post',
    tag: 'Admin — Catálogo',
    summary: 'Faz upload de arquivo de imagem/GIF do produto para R2/S3',
    security: 'admin',
    pathParams: ['id'],
    requestContentType: 'multipart/form-data',
    successStatus: '201',
  },
  {
    path: '/api/admin/products/{id}/media/{mediaId}',
    method: 'patch',
    tag: 'Admin — Catálogo',
    summary: 'Atualiza posição, papel ou metadados de uma mídia do produto',
    security: 'admin',
    pathParams: ['id', 'mediaId'],
    requestBodyRef: 'ProductMediaUpdateRequest',
    extraStatuses: { '404': 'Mídia não encontrada.' },
  },
  {
    path: '/api/admin/products/{id}/media/{mediaId}',
    method: 'delete',
    tag: 'Admin — Catálogo',
    summary: 'Remove mídia do produto e do storage',
    security: 'admin',
    pathParams: ['id', 'mediaId'],
    extraStatuses: { '404': 'Mídia não encontrada.' },
  },
  {
    path: '/api/admin/categories',
    method: 'get',
    tag: 'Admin — Catálogo',
    summary: 'Lista categorias de produtos',
    security: 'admin',
  },
  {
    path: '/api/admin/categories',
    method: 'post',
    tag: 'Admin — Catálogo',
    summary: 'Cria nova categoria de produtos',
    security: 'admin',
    requestBodyRef: 'CategoryCreateRequest',
    successStatus: '201',
  },
  {
    path: '/api/admin/categories/{id}',
    method: 'patch',
    tag: 'Admin — Catálogo',
    summary: 'Atualiza nome ou status ativo de uma categoria',
    security: 'admin',
    pathParams: ['id'],
    requestBodyRef: 'CategoryUpdateRequest',
    extraStatuses: { '404': 'Categoria não encontrada.' },
  },
  {
    path: '/api/admin/batches',
    method: 'get',
    tag: 'Admin — Catálogo',
    summary: 'Lista lotes de produção e estoque (paginado)',
    security: 'admin',
    queryParams: PAGINATION_PARAMS,
    successSchemaRef: 'PaginatedResponse',
  },
  {
    path: '/api/admin/batches',
    method: 'post',
    tag: 'Admin — Catálogo',
    summary: 'Cria novo lote de produto com preço, estoque e agendamento',
    security: 'admin',
    requestBodyRef: 'BatchMutationRequest',
    successStatus: '201',
  },
  {
    path: '/api/admin/batches/{id}',
    method: 'get',
    tag: 'Admin — Catálogo',
    summary: 'Obtém detalhes de um lote',
    security: 'admin',
    pathParams: ['id'],
    extraStatuses: { '404': 'Lote não encontrado.' },
  },
  {
    path: '/api/admin/batches/{id}',
    method: 'patch',
    tag: 'Admin — Catálogo',
    summary: 'Atualiza preço, estoque, datas ou status de um lote',
    security: 'admin',
    pathParams: ['id'],
    requestBodyRef: 'BatchMutationRequest',
    extraStatuses: { '404': 'Lote não encontrado.' },
  },
  {
    path: '/api/admin/batches/{id}',
    method: 'delete',
    tag: 'Admin — Catálogo',
    summary: 'Remove lote quando elegível',
    security: 'admin',
    pathParams: ['id'],
    extraStatuses: { '404': 'Lote não encontrado.', '409': 'Lote já possui pedidos.' },
  },
  {
    path: '/api/admin/promotions',
    method: 'get',
    tag: 'Admin — Catálogo',
    summary: 'Lista cupons e promoções (paginado)',
    security: 'admin',
    queryParams: PAGINATION_PARAMS,
    successSchemaRef: 'PaginatedResponse',
  },
  {
    path: '/api/admin/promotions',
    method: 'post',
    tag: 'Admin — Catálogo',
    summary: 'Cria nova promoção ou cupom de desconto',
    security: 'admin',
    requestBodyRef: 'PromotionMutationRequest',
    successStatus: '201',
  },
  {
    path: '/api/admin/promotions/{id}',
    method: 'get',
    tag: 'Admin — Catálogo',
    summary: 'Obtém detalhes de uma promoção',
    security: 'admin',
    pathParams: ['id'],
    extraStatuses: { '404': 'Promoção não encontrada.' },
  },
  {
    path: '/api/admin/promotions/{id}',
    method: 'patch',
    tag: 'Admin — Catálogo',
    summary: 'Atualiza regras ou validade de uma promoção',
    security: 'admin',
    pathParams: ['id'],
    requestBodyRef: 'PromotionMutationRequest',
    extraStatuses: { '404': 'Promoção não encontrada.' },
  },
  {
    path: '/api/admin/promotions/{id}',
    method: 'delete',
    tag: 'Admin — Catálogo',
    summary: 'Remove promoção',
    security: 'admin',
    pathParams: ['id'],
    extraStatuses: { '404': 'Promoção não encontrada.' },
  },

  // --- Admin: Pedidos e NF-e ---
  {
    path: '/api/admin/orders',
    method: 'get',
    tag: 'Admin — Pedidos e NF-e',
    summary: 'Lista todos os pedidos da loja (paginado e filtrável por status/busca)',
    security: 'admin',
    queryParams: [
      ...PAGINATION_PARAMS,
      { name: 'status', description: 'Filtro por status do pedido.' },
      { name: 'q', description: 'Busca por código do pedido ou cliente.' },
    ],
    successSchemaRef: 'PaginatedResponse',
  },
  {
    path: '/api/admin/orders/{id}',
    method: 'get',
    tag: 'Admin — Pedidos e NF-e',
    summary: 'Obtém visão completa do pedido (itens, pagamento, envio, NF-e e histórico)',
    security: 'admin',
    pathParams: ['id'],
    extraStatuses: { '404': 'Pedido não encontrado.' },
  },
  {
    path: '/api/admin/orders/{id}',
    method: 'patch',
    tag: 'Admin — Pedidos e NF-e',
    summary: 'Avança ou ajusta status do pedido conforme máquina de estados',
    security: 'admin',
    pathParams: ['id'],
    extraStatuses: { '404': 'Pedido não encontrado.', '409': 'Transição de status inválida.' },
  },
  {
    path: '/api/admin/orders/{id}/dispatch-external',
    method: 'post',
    tag: 'Admin — Pedidos e NF-e',
    summary: 'Registra despacho externo/manual do pedido com código de rastreio',
    security: 'admin',
    pathParams: ['id'],
    requestBodyRef: 'DispatchExternalRequest',
  },
  {
    path: '/api/admin/orders/{id}/recreate',
    method: 'post',
    tag: 'Admin — Pedidos e NF-e',
    summary: 'Recria pedido a partir de um pedido expirado ou cancelado',
    security: 'admin',
    pathParams: ['id'],
  },
  {
    path: '/api/admin/orders/{id}/reprocess',
    method: 'post',
    tag: 'Admin — Pedidos e NF-e',
    summary: 'Reprocessa orquestração de fulfilment (NF-e / envio) do pedido',
    security: 'admin',
    pathParams: ['id'],
  },
  {
    path: '/api/admin/nfe',
    method: 'get',
    tag: 'Admin — Pedidos e NF-e',
    summary: 'Lista documentos fiscais (NF-e) com filtros de status e busca',
    security: 'admin',
    queryParams: [...PAGINATION_PARAMS, { name: 'status', description: 'Filtro por status fiscal.' }],
    successSchemaRef: 'PaginatedResponse',
  },
  {
    path: '/api/admin/orders/{id}/nfe',
    method: 'post',
    tag: 'Admin — Pedidos e NF-e',
    summary: 'Emite ou reemite NF-e modelo 55 para o pedido via Dados Jah',
    security: 'admin',
    pathParams: ['id'],
  },
  {
    path: '/api/admin/orders/{id}/nfe',
    method: 'delete',
    tag: 'Admin — Pedidos e NF-e',
    summary: 'Cancela NF-e autorizada do pedido',
    security: 'admin',
    pathParams: ['id'],
  },
  {
    path: '/api/admin/orders/{id}/nfe/manual',
    method: 'post',
    tag: 'Admin — Pedidos e NF-e',
    summary: 'Anexa manualmente XML/DANFE emitidos fora da automação',
    security: 'admin',
    pathParams: ['id'],
    requestContentType: 'multipart/form-data',
    successStatus: '201',
  },
  {
    path: '/api/admin/orders/{id}/nfe/manual',
    method: 'put',
    tag: 'Admin — Pedidos e NF-e',
    summary: 'Atualiza metadados ou substitui anexo manual de NF-e',
    security: 'admin',
    pathParams: ['id'],
    requestBodyRef: 'ManualNfePatchRequest',
  },
  {
    path: '/api/admin/orders/{id}/nfe/download',
    method: 'get',
    tag: 'Admin — Pedidos e NF-e',
    summary: 'Baixa XML ou DANFE descriptografado da NF-e do pedido',
    security: 'admin',
    pathParams: ['id'],
    queryParams: [{ name: 'type', description: 'Formato desejado: xml ou danfe.' }],
    successContentType: 'application/octet-stream',
  },

  // --- Admin: Envios, Embalagens e Regras de Frete ---
  {
    path: '/api/admin/shipments/dispatch',
    method: 'post',
    tag: 'Admin — Logística',
    summary: 'Compra etiqueta e despacha envios selecionados via SuperFrete',
    security: 'admin',
  },
  {
    path: '/api/admin/shipments/{id}/confirm-packaging',
    method: 'post',
    tag: 'Admin — Logística',
    summary: 'Confirma embalagem pronta para expedição',
    security: 'admin',
    pathParams: ['id'],
  },
  {
    path: '/api/admin/shipments/{id}/packages/{packageId}',
    method: 'patch',
    tag: 'Admin — Logística',
    summary: 'Ajusta dimensões ou embalagem de um volume do envio',
    security: 'admin',
    pathParams: ['id', 'packageId'],
  },
  {
    path: '/api/admin/shipments/{id}/print',
    method: 'post',
    tag: 'Admin — Logística',
    summary: 'Gera link/arquivo de impressão da etiqueta SuperFrete',
    security: 'admin',
    pathParams: ['id'],
  },
  {
    path: '/api/admin/shipments/{id}/simulate-tracking',
    method: 'post',
    tag: 'Admin — Logística',
    summary: 'Simula avanço de rastreamento em sandbox/dev (bloqueado em produção)',
    security: 'admin',
    pathParams: ['id'],
    extraStatuses: { '403': 'Bloqueado em APP_ENV=production.' },
  },
  {
    path: '/api/admin/packaging',
    method: 'get',
    tag: 'Admin — Logística',
    summary: 'Lista catálogo de embalagens/caixas',
    security: 'admin',
  },
  {
    path: '/api/admin/packaging',
    method: 'post',
    tag: 'Admin — Logística',
    summary: 'Cria nova opção de embalagem',
    security: 'admin',
    requestBodyRef: 'PackagingMutationRequest',
    successStatus: '201',
  },
  {
    path: '/api/admin/packaging/{id}',
    method: 'get',
    tag: 'Admin — Logística',
    summary: 'Obtém detalhes de uma embalagem e seus overrides por produto',
    security: 'admin',
    pathParams: ['id'],
    extraStatuses: { '404': 'Embalagem não encontrada.' },
  },
  {
    path: '/api/admin/packaging/{id}',
    method: 'patch',
    tag: 'Admin — Logística',
    summary: 'Atualiza dimensões, peso ou status de uma embalagem',
    security: 'admin',
    pathParams: ['id'],
    requestBodyRef: 'PackagingMutationRequest',
  },
  {
    path: '/api/admin/packaging/{id}',
    method: 'delete',
    tag: 'Admin — Logística',
    summary: 'Remove opção de embalagem',
    security: 'admin',
    pathParams: ['id'],
  },
  {
    path: '/api/admin/packaging/{id}/overrides',
    method: 'post',
    tag: 'Admin — Logística',
    summary: 'Adiciona override de capacidade de um produto na embalagem',
    security: 'admin',
    pathParams: ['id'],
    requestBodyRef: 'PackagingOverrideRequest',
    successStatus: '201',
  },
  {
    path: '/api/admin/packaging/{id}/overrides/{overrideId}',
    method: 'patch',
    tag: 'Admin — Logística',
    summary: 'Atualiza override de capacidade de produto na embalagem',
    security: 'admin',
    pathParams: ['id', 'overrideId'],
    requestBodyRef: 'PackagingOverrideRequest',
  },
  {
    path: '/api/admin/packaging/{id}/overrides/{overrideId}',
    method: 'delete',
    tag: 'Admin — Logística',
    summary: 'Remove override de capacidade de produto na embalagem',
    security: 'admin',
    pathParams: ['id', 'overrideId'],
  },
  {
    path: '/api/admin/shipping',
    method: 'get',
    tag: 'Admin — Logística',
    summary: 'Lista regras de frete de contingência por UF',
    security: 'admin',
  },
  {
    path: '/api/admin/shipping',
    method: 'patch',
    tag: 'Admin — Logística',
    summary: 'Atualiza regras de frete de contingência em lote',
    security: 'admin',
  },
  {
    path: '/api/admin/shipping/{id}',
    method: 'patch',
    tag: 'Admin — Logística',
    summary: 'Atualiza regra de frete de contingência de uma UF específica',
    security: 'admin',
    pathParams: ['id'],
    requestBodyRef: 'ShippingRuleUpdateRequest',
    extraStatuses: { '404': 'Regra de frete não encontrada.' },
  },
];

export interface OpenApiDocument {
  openapi: string;
  info: Record<string, unknown>;
  servers: Record<string, unknown>[];
  tags: Record<string, unknown>[];
  components: {
    securitySchemes: Record<string, unknown>;
    schemas: Record<string, Record<string, unknown>>;
  };
  paths: Record<string, Record<string, unknown>>;
}

export function buildOpenApiDocument(): OpenApiDocument {
  const paths: Record<string, Record<string, unknown>> = {};

  for (const spec of ROUTE_SPECS) {
    if (!paths[spec.path]) {
      paths[spec.path] = {};
    }
    paths[spec.path][spec.method] = buildOperation(spec);
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'Essência Cósmica — API HTTP',
      version: '0.1.0',
      description:
        'Contrato OpenAPI 3.1 gerado a partir dos schemas Zod v4 e das rotas em `src/app/api/**`. Cobre storefront, checkout/Pix, webhooks, crons e painel administrativo.',
    },
    servers: [
      { url: 'http://localhost:3000', description: 'Desenvolvimento local (Dev Container)' },
      { url: 'https://lojaessenciacosmica.com.br', description: 'Produção' },
    ],
    tags: [
      { name: 'Loja e Catálogo', description: 'Produtos públicos e status de lançamento da loja.' },
      { name: 'Carrinho e Frete', description: 'Reservas temporárias de estoque no Redis e cotação de frete.' },
      { name: 'Autenticação', description: 'Cadastro com OTP, login, Google OAuth, refresh e redefinição de senha.' },
      { name: 'Pedidos e Pix', description: 'Cotação, criação, cancelamento, cobrança Pix e downloads fiscais do cliente.' },
      { name: 'Webhooks e Crons', description: 'Callbacks assinados de provedores externos e rotinas agendadas.' },
      { name: 'Admin — Autenticação', description: 'Login administrativo com MFA por OTP e rotação de sessão.' },
      { name: 'Admin — Operação', description: 'Dashboard, monitoramento, configurações, lançamento, tarefas e clientes.' },
      { name: 'Admin — Catálogo', description: 'Gestão de produtos, mídias, categorias, lotes e promoções.' },
      { name: 'Admin — Pedidos e NF-e', description: 'Operação de pedidos, emissão/cancelamento e anexo manual de NF-e.' },
      { name: 'Admin — Logística', description: 'Envios SuperFrete, etiquetas, embalagens e regras de frete por UF.' },
      { name: 'Sistema e Saúde', description: 'Healthchecks, configuração de monitoramento e especificação OpenAPI.' },
    ],
    components: {
      securitySchemes: {
        customerCookieAuth: {
          type: 'apiKey',
          in: 'cookie',
          name: 'access_token',
          description: 'JWT HS256 em cookie HttpOnly emitido no login/cadastro do cliente.',
        },
        adminCookieAuth: {
          type: 'apiKey',
          in: 'cookie',
          name: 'admin_access_token',
          description: 'JWT HS256 em cookie HttpOnly do realm administrativo (exige MFA + IP allowlist quando configurada).',
        },
        cronSecretAuth: {
          type: 'http',
          scheme: 'bearer',
          description: 'Token CRON_SECRET enviado no cabeçalho Authorization: Bearer <CRON_SECRET>.',
        },
        abacatepayWebhookSignature: {
          type: 'apiKey',
          in: 'header',
          name: 'x-webhook-signature',
          description: 'Assinatura HMAC + query parameter webhookSecret validados na entrega da AbacatePay.',
        },
        superfreteWebhookSecret: {
          type: 'apiKey',
          in: 'header',
          name: 'x-superfrete-signature',
          description: 'Assinatura/segredo validado nas entregas de rastreamento da SuperFrete.',
        },
      },
      schemas: buildComponentSchemas(),
    },
    paths,
  };
}
