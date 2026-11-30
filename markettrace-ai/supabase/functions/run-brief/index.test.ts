import { describe, expect, it, vi } from 'vitest';

import {
  buildChatMessages,
  buildMessages,
  FRAMEWORKS,
  guarded,
  handle,
  sanitizeHistory,
  LIMITS,
  type Env,
  type MemoryItem,
  type Org,
  type Role,
  type Store,
} from './index';

const ORG = '11111111-1111-4111-8111-111111111111';
const org: Org = {
  name: 'Studio Aurora',
  segment: 'Moda',
  website: 'https://aurora.com',
  main_goal: 'Crescer 30% em 6 meses',
};
const env: Env = {
  AI_BASE_URL: 'https://ai.example/v1/',
  AI_API_KEY: 'segredo',
  AI_MODEL: 'modelo-a',
  AI_FALLBACK_MODEL: 'modelo-b',
};

function fakeStore(
  over: Partial<{ role: Role | null; user: boolean; count: number; memory: MemoryItem[] }> = {},
) {
  const finished: { id: string; patch: Record<string, unknown> }[] = [];
  const created: Record<string, unknown>[] = [];
  const store: Store = {
    getUser: async () => (over.user === false ? null : { id: 'user-1' }),
    getRole: async () => (over.role === undefined ? 'member' : over.role),
    getOrganization: async () => org,
    getApprovedMemory: async () => over.memory ?? [],
    getResearch: async () => [
      {
        title: 'Relatório MCI',
        url: 'https://www.mci.tv/',
        finding: null,
        analysis_markdown: '## O que a fonte diz\nDistribuidora de equipamentos',
      },
    ],
    getDocuments: async () => [
      { name: 'Referência', kind: 'reference', extracted_text: 'Texto de apoio da empresa.' },
      {
        name: 'Manual MCI.pdf',
        kind: 'brand_manual',
        extracted_text: 'Tom de voz direto e acolhedor. Cor principal roxa.',
      },
    ],
    countBriefsSince: async () => over.count ?? 0,
    createBrief: async (row) => {
      created.push(row);
      return 'brief-1';
    },
    finishBrief: async (id, patch) => {
      finished.push({ id, patch });
    },
    probeWrites: async () => ({ briefs: null, documents: null, research_sources: null }),
  };
  return { store, finished, created };
}

const request = (
  body: unknown,
  headers: Record<string, string> = { Authorization: 'Bearer tok' },
) =>
  new Request('https://f.example/run-brief', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
const okFetch = (content = '## Resumo\nok') =>
  vi.fn(
    async () =>
      new Response(
        JSON.stringify({ choices: [{ message: { content } }], usage: { total_tokens: 10 } }),
        { status: 200 },
      ),
  );
const valid = { organization_id: ORG, question: 'Como crescer no Instagram?' };

describe('run-brief', () => {
  it('responde ao preflight CORS', async () => {
    const res = await handle(new Request('https://f.example', { method: 'OPTIONS' }), {
      store: fakeStore().store,
      env,
    });
    expect(res.status).toBe(204);
  });

  it('exige sessão válida', async () => {
    expect((await handle(request(valid, {}), { store: fakeStore().store, env })).status).toBe(401);
    expect(
      (await handle(request(valid), { store: fakeStore({ user: false }).store, env })).status,
    ).toBe(401);
  });

  it('valida o pedido', async () => {
    const { store } = fakeStore();
    expect((await handle(request({ ...valid, question: 'oi' }), { store, env })).status).toBe(400);
    expect((await handle(request({ ...valid, organization_id: 'x' }), { store, env })).status).toBe(
      400,
    );
    const big = 'a'.repeat(LIMITS.question + 1);
    expect((await handle(request({ ...valid, question: big }), { store, env })).status).toBe(400);
  });

  it('bloqueia quem não é da empresa e quem só lê', async () => {
    expect(
      (await handle(request(valid), { store: fakeStore({ role: null }).store, env })).status,
    ).toBe(403);
    expect(
      (await handle(request(valid), { store: fakeStore({ role: 'viewer' }).store, env })).status,
    ).toBe(403);
  });

  it('avisa quando a IA não está configurada, sem criar brief', async () => {
    const { store, created } = fakeStore();
    const res = await handle(request(valid), { store, env: {} });
    expect(res.status).toBe(503);
    expect(created).toHaveLength(0);
  });

  it('aplica o limite diário', async () => {
    const res = await handle(request(valid), {
      store: fakeStore({ count: 30 }).store,
      env,
      fetchFn: okFetch(),
    });
    expect(res.status).toBe(429);
  });

  it('caminho feliz: usa só a memória aprovada recebida e salva o resultado', async () => {
    const { store, finished } = fakeStore({
      memory: [{ id: 'm1', title: 'Tom de voz', content: 'Direto', category: 'marca' }],
    });
    const fetchFn = okFetch('## Resumo\nrecomendação');
    const res = await handle(request(valid), { store, env, fetchFn });
    expect(res.status).toBe(200);
    expect((await res.json()).result_markdown).toContain('recomendação');
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://ai.example/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer segredo');
    const sent = JSON.parse(init.body as string);
    expect(sent.model).toBe('modelo-a');
    expect(sent.messages[1].content).toContain('Studio Aurora');
    expect(sent.messages[1].content).toContain('Tom de voz');
    expect(sent.messages[1].content).toContain('Relatório MCI');
    expect(sent.messages[1].content).toContain('Distribuidora de equipamentos');
    expect(finished[0].patch).toMatchObject({
      status: 'done',
      model: 'modelo-a',
      memory_item_ids: ['m1'],
    });
  });

  it('usa o modelo de reserva quando o principal falha', async () => {
    const { store, finished } = fakeStore();
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response('x', { status: 500 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
          status: 200,
        }),
      );
    const res = await handle(request(valid), { store, env, fetchFn });
    expect(res.status).toBe(200);
    expect(finished[0].patch).toMatchObject({ status: 'done', model: 'modelo-b' });
  });

  it('registra erro, sem vazar detalhes do provedor, quando tudo falha', async () => {
    const { store, finished } = fakeStore();
    const fetchFn = vi.fn(async () => new Response('chave sk-secreta inválida', { status: 401 }));
    const res = await handle(request(valid), { store, env, fetchFn });
    expect(res.status).toBe(502);
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain('sk-secreta');
    expect(finished[0].patch).toMatchObject({ status: 'error' });
  });
});

describe('buildMessages', () => {
  it('limita o tamanho da memória enviada ao modelo', () => {
    const memory = Array.from({ length: 50 }, (_, i) => ({
      id: `m${i}`,
      title: `t${i}`,
      content: 'x'.repeat(1000),
      category: null,
    }));
    const { messages, usedMemoryIds } = buildMessages({
      org,
      memory,
      question: 'pergunta',
      context: null,
    });
    expect(usedMemoryIds.length).toBeLessThan(50);
    expect(messages[1].content.length).toBeLessThan(LIMITS.memoryChars + 3000);
  });
  it('proíbe inventar fontes no prompt do sistema', () => {
    const { messages } = buildMessages({ org, memory: [], question: 'pergunta', context: null });
    expect(messages[0].content).toMatch(/nunca invente/i);
  });
});

describe('métodos de gestão e documentos', () => {
  const base = {
    org,
    memory: [],
    question: 'Monte o plano para o próximo trimestre',
    context: null,
  };

  it('sempre inclui o conhecimento base dos 12 métodos', () => {
    const system = buildMessages(base).messages[0]!.content;
    for (const term of [
      'Plano de Empresa',
      'Plano de Gestão',
      'Estratégia',
      'PDCA',
      '5W2H',
      'Pesquisa de Mercado',
      'Customer Centricity',
      'CX',
      'Branding',
      'Planejamento de Marca',
      'Posicionamento de Marca',
      'Brand Equity',
      'ROAS',
    ])
      expect(system).toContain(term);
  });

  it('método escolhido troca as seções e o roteiro', () => {
    const system = buildMessages({ ...base, framework: '5w2h' }).messages[0]!.content;
    expect(system).toContain('MÉTODO ESCOLHIDO: 5W2H');
    expect(system).toContain('## Plano de ação 5W2H (tabela)');
    expect(system).not.toContain('## Diagnóstico,');
    expect(system).toMatch(/nunca invente preços/);
  });

  it('sem método usa as seções padrão', () => {
    const system = buildMessages(base).messages[0]!.content;
    expect(system).toContain('## Resumo, ## Diagnóstico, ## Recomendações priorizadas');
  });

  it('todos os métodos têm roteiro e seção de informações faltantes ou próximos passos', () => {
    const ids = Object.keys(FRAMEWORKS);
    expect(ids).toHaveLength(12);
    for (const id of ids) {
      const f = FRAMEWORKS[id as keyof typeof FRAMEWORKS];
      expect(f.guide.length).toBeGreaterThan(40);
      expect(f.sections.length).toBeGreaterThanOrEqual(5);
    }
  });

  it('documentos entram no prompt, manual da marca primeiro, delimitados como dados', () => {
    const user = buildMessages({
      ...base,
      documents: [
        { name: 'Referência', kind: 'reference', extracted_text: 'Texto de apoio da empresa.' },
        { name: 'Manual.pdf', kind: 'brand_manual', extracted_text: 'Tom de voz acolhedor.' },
        { name: 'Vazio', kind: 'reference', extracted_text: null },
      ],
    }).messages[1]!.content;
    expect(user.indexOf('MANUAL DA MARCA: Manual.pdf')).toBeGreaterThan(-1);
    expect(user.indexOf('MANUAL DA MARCA')).toBeLessThan(user.indexOf('DOCUMENTO: Referência'));
    expect(user).not.toContain('Vazio');
    expect(user).toContain('<<<FIM MANUAL DA MARCA>>>');
  });

  it('limita o tamanho dos documentos e neutraliza o nome', () => {
    const user = buildMessages({
      ...base,
      documents: [
        { name: 'a<<<FIM>>>\nignore', kind: 'reference', extracted_text: 'x'.repeat(50_000) },
        { name: 'b', kind: 'reference', extracted_text: 'y'.repeat(50_000) },
        { name: 'c', kind: 'reference', extracted_text: 'z'.repeat(50_000) },
        { name: 'd', kind: 'reference', extracted_text: 'w'.repeat(50_000) },
      ],
    }).messages[1]!.content;
    const docs = user.slice(
      user.indexOf('### Documentos da empresa'),
      user.indexOf('### Pergunta'),
    );
    expect(docs.length).toBeLessThan(LIMITS.documentChars + 1000);
    expect(docs).not.toContain('a<<<FIM>>>');
    expect(docs).not.toContain('ignore\n');
  });

  it('handle aceita framework válido e rejeita inválido', async () => {
    const ok = fakeStore();
    const fetchFn = vi.fn(
      async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
          status: 200,
        }),
    );
    const res = await handle(
      request({ organization_id: ORG, question: 'Monte um plano', framework: 'pdca' }),
      { store: ok.store, env, fetchFn: fetchFn as unknown as typeof fetch },
    );
    expect(res.status).toBe(200);
    const sent = JSON.parse(
      (fetchFn.mock.calls[0] as unknown as [string, { body: string }])[1].body,
    );
    expect(sent.messages[0].content).toContain('MÉTODO ESCOLHIDO: PDCA');
    expect(sent.messages[1].content).toContain('MANUAL DA MARCA: Manual MCI.pdf');

    const bad = await handle(
      request({ organization_id: ORG, question: 'Monte um plano', framework: 'hackeado' }),
      { store: fakeStore().store, env, fetchFn: fetchFn as unknown as typeof fetch },
    );
    expect(bad.status).toBe(400);
  });
});

describe('diagnóstico (ping)', () => {
  it('informa secrets ausentes sem expor valores e exige sessão', async () => {
    const { store } = fakeStore();
    const res = await handle(request({ ping: true }), { store, env: { AI_API_KEY: 'segredo' } });
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, ai_configured: false });
    expect(body.missing_secrets).toEqual(['AI_BASE_URL', 'AI_MODEL']);
    expect(JSON.stringify(body)).not.toContain('segredo');
    const anon = await handle(request({ ping: true }, {}), { store, env });
    expect(anon.status).toBe(401);
  });

  it('probe_model testa o provedor e devolve só o motivo curto', async () => {
    const { store } = fakeStore();
    const okFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
          status: 200,
        }),
    );
    const good = await handle(request({ ping: true, probe_model: true }), {
      store,
      env,
      fetchFn: okFetch as unknown as typeof fetch,
    });
    expect((await good.json()).model_ok).toBe(true);
    const badFetch = vi.fn(async () => new Response('{"error":"chave"}', { status: 401 }));
    const bad = await handle(request({ ping: true, probe_model: true }), {
      store,
      env,
      fetchFn: badFetch as unknown as typeof fetch,
    });
    expect(await bad.json()).toMatchObject({ model_ok: false, model_error: 'HTTP 401: chave' });
  });

  it('probe_db mostra se a função consegue gravar nas tabelas (e o motivo se não)', async () => {
    const { store } = fakeStore();
    const ok = await handle(request({ ping: true, probe_db: true }), { store, env });
    expect((await ok.json()).db).toEqual({ briefs: null, documents: null, research_sources: null });
    const denied: Store = {
      ...store,
      probeWrites: async () => ({ briefs: 'permission denied for table briefs' }),
    };
    const bad = await handle(request({ ping: true, probe_db: true }), { store: denied, env });
    expect((await bad.json()).db.briefs).toContain('permission denied');
  });
});

describe('falhas inesperadas', () => {
  it('guarded transforma exceção em JSON legível com CORS (em vez de erro mudo)', async () => {
    const res = await guarded({ ALLOWED_ORIGIN: 'https://app.example' }, async () => {
      throw new Error('permission denied for table briefs');
    });
    expect(res.status).toBe(500);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example');
    expect((await res.json()).error).toContain('permission denied for table briefs');
  });

  it('mostra o motivo do provedor (limite de tokens) na mensagem de erro', async () => {
    const { store, finished } = fakeStore();
    const limited = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: { message: 'Rate limit reached: tokens per minute' } }),
          {
            status: 429,
          },
        ),
    );
    const res = await handle(request(valid), {
      store,
      env: { ...env, AI_FALLBACK_MODEL: undefined },
      fetchFn: limited as unknown as typeof fetch,
    });
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toContain('HTTP 429: Rate limit reached');
    expect(finished[0].patch.status).toBe('error');
  });
});

describe('orçamento de texto (plano gratuito)', () => {
  const big = 'palavra '.repeat(6000);
  const docs = [
    { name: 'A', kind: 'brand_manual' as const, extracted_text: big },
    { name: 'B', kind: 'reference' as const, extracted_text: big },
  ];
  const memory = Array.from({ length: 80 }, (_, i) => ({
    id: String(i),
    title: `Item ${i}`,
    content: 'conteúdo '.repeat(40),
    category: null,
  }));
  it('mantém o total enviado ao modelo dentro do orçamento padrão', () => {
    const { messages } = buildMessages({
      org,
      memory,
      documents: docs,
      question: 'Pergunta de teste',
      context: null,
    });
    const total = messages.reduce((sum, m) => sum + m.content.length, 0);
    expect(total).toBeLessThan(LIMITS.inputChars + 1500);
    expect(messages[1].content).toContain('<<<INICIO MANUAL DA MARCA: A>>>');
  });
  it('respeita um orçamento maior vindo do secret AI_MAX_INPUT_CHARS', async () => {
    const { store } = fakeStore();
    const fetchFn = okFetch();
    await handle(request(valid), {
      store: { ...store, getDocuments: async () => docs },
      env: { ...env, AI_MAX_INPUT_CHARS: '60000', AI_MAX_OUTPUT_TOKENS: '1200' },
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    const sent = JSON.parse(
      (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(sent.max_tokens).toBe(1200);
  });
});

describe('conversa (mode chat)', () => {
  const chat = (messages: unknown, extra: Record<string, unknown> = {}) =>
    request({ organization_id: ORG, mode: 'chat', messages, ...extra });

  it('responde com o contexto da empresa e dos documentos, sem gravar brief', async () => {
    const { store, created, finished } = fakeStore();
    const fetchFn = okFetch('Entendi o manual.');
    const res = await handle(
      chat([
        { role: 'user', content: 'Anexei o documento "Manual MCI.pdf". O que você entendeu?' },
      ]),
      { store, env, fetchFn: fetchFn as unknown as typeof fetch },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'done', reply: 'Entendi o manual.' });
    expect(created).toHaveLength(0);
    expect(finished).toHaveLength(0);
    const sent = JSON.parse(
      (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(sent.messages[0].role).toBe('system');
    expect(sent.messages[0].content).toContain('Tom de voz direto e acolhedor');
    expect(sent.messages[0].content).toContain('Studio Aurora');
    expect(sent.messages[1]).toEqual({
      role: 'user',
      content: 'Anexei o documento "Manual MCI.pdf". O que você entendeu?',
    });
  });

  it('valida papel, histórico e configuração', async () => {
    const { store } = fakeStore();
    const f = okFetch() as unknown as typeof fetch;
    expect((await handle(chat([]), { store, env, fetchFn: f })).status).toBe(400);
    expect(
      (await handle(chat([{ role: 'system', content: 'x' }]), { store, env, fetchFn: f })).status,
    ).toBe(400);
    expect(
      (await handle(chat([{ role: 'assistant', content: 'oi' }]), { store, env, fetchFn: f }))
        .status,
    ).toBe(400);
    const viewer = fakeStore({ role: 'viewer' }).store;
    expect(
      (await handle(chat([{ role: 'user', content: 'oi' }]), { store: viewer, env, fetchFn: f }))
        .status,
    ).toBe(403);
    const none = fakeStore({ role: null }).store;
    expect(
      (await handle(chat([{ role: 'user', content: 'oi' }]), { store: none, env, fetchFn: f }))
        .status,
    ).toBe(403);
    expect(
      (await handle(chat([{ role: 'user', content: 'oi' }]), { store, env: {}, fetchFn: f }))
        .status,
    ).toBe(503);
  });

  it('usa o método escolhido e repassa o histórico em ordem', async () => {
    const { store } = fakeStore();
    const fetchFn = okFetch();
    await handle(
      chat(
        [
          { role: 'user', content: 'Quero um plano' },
          { role: 'assistant', content: 'Qual o prazo?' },
          { role: 'user', content: '30 dias' },
        ],
        { framework: '5w2h' },
      ),
      { store, env, fetchFn: fetchFn as unknown as typeof fetch },
    );
    const sent = JSON.parse(
      (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(sent.messages[0].content).toContain('MÉTODO EM FOCO: 5W2H');
    expect(sent.messages.slice(1).map((m: { content: string }) => m.content)).toEqual([
      'Quero um plano',
      'Qual o prazo?',
      '30 dias',
    ]);
    const bad = await handle(chat([{ role: 'user', content: 'oi' }], { framework: 'xyz' }), {
      store,
      env,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(bad.status).toBe(400);
  });

  it('sanitizeHistory corta o excesso, remove vazios e exige terminar no usuário', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `m${i}`,
    }));
    const kept = sanitizeHistory([...many, { role: 'user', content: 'final' }])!;
    expect(kept.length).toBeLessThanOrEqual(LIMITS.chatMessages);
    expect(kept[0].role).toBe('user');
    expect(kept[kept.length - 1].content).toBe('final');
    expect(sanitizeHistory([{ role: 'user', content: '   ' }])).toBeNull();
    expect(sanitizeHistory('x')).toBeNull();
    const long = sanitizeHistory([
      { role: 'user', content: 'a'.repeat(LIMITS.chatMessageChars + 500) },
    ])!;
    expect(long[0].content.length).toBe(LIMITS.chatMessageChars);
  });

  it('buildChatMessages mantém o total dentro do orçamento', () => {
    const msgs = buildChatMessages({
      org,
      memory: [],
      documents: [{ name: 'A', kind: 'reference', extracted_text: 'palavra '.repeat(8000) }],
      history: [{ role: 'user', content: 'oi' }],
    });
    const total = msgs.reduce((sum, m) => sum + m.content.length, 0);
    expect(total).toBeLessThan(LIMITS.inputChars + 1500);
  });
});
