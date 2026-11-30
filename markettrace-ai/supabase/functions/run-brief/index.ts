// Edge Function `run-brief` — MarketTrace AI.
// Recebe uma pergunta (brief), monta o contexto SOMENTE da empresa do usuário (perfil da empresa +
// memória aprovada), chama um modelo de IA por um endpoint compatível com a API de chat da OpenAI
// e salva o resultado. O provedor/modelo são configuráveis por secrets (nada fixo no código):
//   AI_BASE_URL, AI_API_KEY, AI_MODEL, [AI_FALLBACK_MODEL], [AI_DAILY_LIMIT], [ALLOWED_ORIGIN]
// A chave da IA nunca vai ao navegador. Esta função NÃO registra o conteúdo das perguntas nem das respostas.
// Arquivo único de propósito: pode ser colado no editor de Edge Functions do painel do Supabase.

export type Role = 'owner' | 'admin' | 'member' | 'viewer';
export type Org = {
  name: string;
  segment: string | null;
  website: string | null;
  main_goal: string | null;
};
export type MemoryItem = { id: string; title: string; content: string; category: string | null };

export interface Store {
  getUser(jwt: string): Promise<{ id: string } | null>;
  getRole(jwt: string, orgId: string, userId: string): Promise<Role | null>;
  getOrganization(jwt: string, orgId: string): Promise<Org | null>;
  getApprovedMemory(jwt: string, orgId: string): Promise<MemoryItem[]>;
  countBriefsSince(orgId: string, sinceIso: string): Promise<number>;
  createBrief(row: {
    organization_id: string;
    created_by: string;
    question: string;
    context: string | null;
  }): Promise<string>;
  finishBrief(
    id: string,
    patch: {
      status: 'done' | 'error';
      result_markdown?: string;
      model?: string;
      error_message?: string;
      usage?: Record<string, number> | null;
      memory_item_ids?: string[];
    },
  ): Promise<void>;
}

export type Env = {
  AI_BASE_URL?: string;
  AI_API_KEY?: string;
  AI_MODEL?: string;
  AI_FALLBACK_MODEL?: string;
  AI_DAILY_LIMIT?: string;
  ALLOWED_ORIGIN?: string;
};

export const LIMITS = {
  question: 4000,
  context: 8000,
  memoryChars: 12000,
  orgGoalChars: 8000,
  timeoutMs: 110_000,
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function buildMessages(input: {
  org: Org;
  memory: MemoryItem[];
  question: string;
  context: string | null;
}): { messages: { role: 'system' | 'user'; content: string }[]; usedMemoryIds: string[] } {
  const used: string[] = [];
  let memoryText = '';
  for (const item of input.memory) {
    const block = `- [${item.category ?? 'geral'}] ${item.title}: ${item.content}\n`;
    if (memoryText.length + block.length > LIMITS.memoryChars) break;
    memoryText += block;
    used.push(item.id);
  }
  const { org } = input;
  const company = [
    `Nome: ${org.name}`,
    org.segment ? `Segmento: ${org.segment}` : null,
    org.website ? `Site: ${org.website}` : null,
    org.main_goal
      ? `Objetivo e contexto informados pela empresa:\n${org.main_goal.slice(0, LIMITS.orgGoalChars)}`
      : null,
  ]
    .filter(Boolean)
    .join('\n');

  const system = [
    'Você é a MarketTrace AI, especialista em estratégia e marketing digital que apoia equipes de marketing.',
    'Responda em português do Brasil, de forma prática e acionável.',
    'Use APENAS o contexto da empresa e a memória fornecidos abaixo, mais conhecimento geral de marketing.',
    'Você NÃO tem acesso à internet nem a dados de mercado em tempo real: nunca invente números, pesquisas, fontes, links ou métricas.',
    'Quando faltar informação, diga o que falta e trate como premissa explícita.',
    'Estruture a resposta em Markdown com estas seções: ## Resumo, ## Diagnóstico, ## Recomendações priorizadas, ## Riscos e premissas, ## Próximos passos, ## Informações que faltam.',
  ].join('\n');

  const user = [
    '### Empresa',
    company,
    '',
    '### Memória empresarial aprovada',
    memoryText || '(nenhuma memória aprovada ainda)',
    '',
    input.context ? `### Contexto adicional do pedido\n${input.context}\n` : '',
    '### Pergunta',
    input.question,
  ].join('\n');

  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    usedMemoryIds: used,
  };
}

type Deps = { store: Store; env: Env; fetchFn?: typeof fetch; now?: () => Date };

function cors(env: Env): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function json(env: Env, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...cors(env) },
  });
}

async function callModel(
  fetchFn: typeof fetch,
  env: Env,
  model: string,
  messages: { role: string; content: string }[],
): Promise<{ content: string; usage: Record<string, number> | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIMITS.timeoutMs);
  try {
    const response = await fetchFn(
      `${(env.AI_BASE_URL ?? '').replace(/\/+$/, '')}/chat/completions`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.AI_API_KEY}` },
        body: JSON.stringify({ model, messages, temperature: 0.4, max_tokens: 3500 }),
      },
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) throw new Error('resposta vazia');
    const u = data.usage;
    return {
      content,
      usage: u
        ? {
            prompt_tokens: u.prompt_tokens ?? 0,
            completion_tokens: u.completion_tokens ?? 0,
            total_tokens: u.total_tokens ?? 0,
          }
        : null,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const { store, env } = deps;
  const fetchFn = deps.fetchFn ?? fetch;
  const now = deps.now ?? (() => new Date());

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env) });
  if (req.method !== 'POST') return json(env, 405, { error: 'Método não permitido.' });

  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return json(env, 401, { error: 'Sessão ausente. Entre novamente.' });
  const user = await store.getUser(jwt);
  if (!user) return json(env, 401, { error: 'Sessão inválida ou expirada. Entre novamente.' });

  let body: { organization_id?: unknown; question?: unknown; context?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(env, 400, { error: 'Pedido inválido.' });
  }
  const orgId = typeof body.organization_id === 'string' ? body.organization_id : '';
  const question = typeof body.question === 'string' ? body.question.trim() : '';
  const context =
    typeof body.context === 'string' && body.context.trim() ? body.context.trim() : null;
  if (!UUID.test(orgId)) return json(env, 400, { error: 'Empresa inválida.' });
  if (question.length < 5)
    return json(env, 400, { error: 'Escreva a pergunta com pelo menos 5 caracteres.' });
  if (question.length > LIMITS.question)
    return json(env, 400, {
      error: `A pergunta pode ter no máximo ${LIMITS.question} caracteres.`,
    });
  if (context && context.length > LIMITS.context)
    return json(env, 400, {
      error: `O contexto adicional pode ter no máximo ${LIMITS.context} caracteres.`,
    });

  const role = await store.getRole(jwt, orgId, user.id);
  if (!role) return json(env, 403, { error: 'Você não tem acesso a esta empresa.' });
  if (role === 'viewer')
    return json(env, 403, { error: 'Seu papel nesta empresa é somente leitura.' });

  if (!env.AI_BASE_URL || !env.AI_API_KEY || !env.AI_MODEL)
    return json(env, 503, { error: 'A IA ainda não foi configurada neste ambiente.' });

  const limit = Number(env.AI_DAILY_LIMIT) > 0 ? Number(env.AI_DAILY_LIMIT) : 30;
  const since = new Date(now().getTime() - 24 * 3600 * 1000).toISOString();
  if ((await store.countBriefsSince(orgId, since)) >= limit)
    return json(env, 429, {
      error: `Limite diário de ${limit} análises por empresa atingido. Tente amanhã.`,
    });

  const [org, memory] = await Promise.all([
    store.getOrganization(jwt, orgId),
    store.getApprovedMemory(jwt, orgId),
  ]);
  if (!org) return json(env, 403, { error: 'Você não tem acesso a esta empresa.' });

  const { messages, usedMemoryIds } = buildMessages({ org, memory, question, context });
  const briefId = await store.createBrief({
    organization_id: orgId,
    created_by: user.id,
    question,
    context,
  });

  const models = [env.AI_MODEL, env.AI_FALLBACK_MODEL].filter((m): m is string => Boolean(m));
  let lastReason = 'falha desconhecida';
  for (const model of models) {
    try {
      const out = await callModel(fetchFn, env, model, messages);
      await store.finishBrief(briefId, {
        status: 'done',
        result_markdown: out.content,
        model,
        usage: out.usage,
        memory_item_ids: usedMemoryIds,
      });
      return json(env, 200, {
        brief_id: briefId,
        status: 'done',
        result_markdown: out.content,
        model,
      });
    } catch (error) {
      lastReason = error instanceof Error ? error.message : 'falha desconhecida';
    }
  }
  const message = `O provedor de IA não respondeu (${lastReason}). Tente novamente em instantes.`;
  await store.finishBrief(briefId, {
    status: 'error',
    error_message: message,
    memory_item_ids: usedMemoryIds,
  });
  return json(env, 502, { error: message, brief_id: briefId });
}

type DenoLike = {
  Deno?: {
    serve: (handler: (req: Request) => Response | Promise<Response>) => unknown;
    env: { get(key: string): string | undefined };
  };
};

// ------------------------------------------------------------------ implementação com Supabase (Deno)
async function createSupabaseStore(): Promise<Store> {
  const specifier = 'npm:@supabase/supabase-js@2';
  const { createClient } = await import(/* @vite-ignore */ specifier);
  const denoEnv = (globalThis as unknown as DenoLike).Deno!.env;
  const url = denoEnv.get('SUPABASE_URL') as string;
  const anon = denoEnv.get('SUPABASE_ANON_KEY') as string;
  const service = denoEnv.get('SUPABASE_SERVICE_ROLE_KEY') as string;
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, service, opts);
  const asUser = (jwt: string) =>
    createClient(url, anon, { ...opts, global: { headers: { Authorization: `Bearer ${jwt}` } } });

  return {
    async getUser(jwt) {
      const { data, error } = await admin.auth.getUser(jwt);
      return error || !data.user ? null : { id: data.user.id };
    },
    async getRole(jwt, orgId, userId) {
      const { data } = await asUser(jwt)
        .from('organization_members')
        .select('role')
        .eq('organization_id', orgId)
        .eq('user_id', userId)
        .maybeSingle();
      return (data?.role as Role | undefined) ?? null;
    },
    async getOrganization(jwt, orgId) {
      const { data } = await asUser(jwt)
        .from('organizations')
        .select('name, segment, website, main_goal')
        .eq('id', orgId)
        .maybeSingle();
      return (data as Org | null) ?? null;
    },
    async getApprovedMemory(jwt, orgId) {
      const { data } = await asUser(jwt)
        .from('memory_items')
        .select('id, title, content, category')
        .eq('organization_id', orgId)
        .eq('status', 'approved')
        .order('updated_at', { ascending: false })
        .limit(200);
      return (data as MemoryItem[] | null) ?? [];
    },
    async countBriefsSince(orgId, sinceIso) {
      const { count } = await admin
        .from('briefs')
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .gte('created_at', sinceIso);
      return count ?? 0;
    },
    async createBrief(row) {
      const { data, error } = await admin.from('briefs').insert(row).select('id').single();
      if (error || !data) throw new Error('não foi possível registrar o brief');
      return data.id as string;
    },
    async finishBrief(id, patch) {
      await admin
        .from('briefs')
        .update({ ...patch, completed_at: new Date().toISOString() })
        .eq('id', id);
    },
  };
}

const maybeDeno = (globalThis as unknown as DenoLike).Deno;
if (maybeDeno?.serve) {
  let storePromise: Promise<Store> | null = null;
  maybeDeno.serve((req: Request) => {
    const env: Env = {
      AI_BASE_URL: maybeDeno.env.get('AI_BASE_URL'),
      AI_API_KEY: maybeDeno.env.get('AI_API_KEY'),
      AI_MODEL: maybeDeno.env.get('AI_MODEL'),
      AI_FALLBACK_MODEL: maybeDeno.env.get('AI_FALLBACK_MODEL'),
      AI_DAILY_LIMIT: maybeDeno.env.get('AI_DAILY_LIMIT'),
      ALLOWED_ORIGIN: maybeDeno.env.get('ALLOWED_ORIGIN'),
    };
    storePromise ??= createSupabaseStore();
    return storePromise.then((store) => handle(req, { store, env }));
  });
}
