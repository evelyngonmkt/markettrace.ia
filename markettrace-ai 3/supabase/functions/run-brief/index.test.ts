import { describe, expect, it, vi } from 'vitest';

import {
  buildMessages,
  handle,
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
    countBriefsSince: async () => over.count ?? 0,
    createBrief: async (row) => {
      created.push(row);
      return 'brief-1';
    },
    finishBrief: async (id, patch) => {
      finished.push({ id, patch });
    },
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
