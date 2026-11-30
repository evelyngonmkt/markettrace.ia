// Edge Function `extract-document` — MarketTrace AI.
// Lê um documento já enviado ao Storage (PDF, .txt ou .md), extrai o texto e grava em documents.extracted_text,
// para que a IA possa usar o manual da marca e outros documentos da empresa.
// Não usa IA e não precisa dos secrets AI_*. Só valida o usuário, o papel e lê o arquivo do bucket privado.
// Imagens ficam anexadas, mas a IA ainda não lê o conteúdo delas (status "unsupported").
// Arquivo único de propósito: pode ser colado no editor de Edge Functions do painel do Supabase.

export type Role = 'owner' | 'admin' | 'member' | 'viewer';
export type DocumentRow = {
  id: string;
  organization_id: string;
  name: string;
  mime_type: string;
  size_bytes: number;
  storage_path: string;
};
export type ExtractionPatch = {
  extraction_status: 'pending' | 'done' | 'error' | 'unsupported';
  extracted_text?: string | null;
  extraction_error?: string | null;
};
export interface Store {
  getUser(jwt: string): Promise<{ id: string } | null>;
  getDocument(jwt: string, id: string): Promise<DocumentRow | null>;
  getRole(jwt: string, orgId: string, userId: string): Promise<Role | null>;
  download(path: string): Promise<Uint8Array | null>;
  markDocument(id: string, patch: ExtractionPatch): Promise<void>;
}
export type Env = { ALLOWED_ORIGIN?: string };
export type PdfExtractor = (bytes: Uint8Array) => Promise<{ text: string; pages: number }>;

export const LIMITS = {
  maxBytes: 10 * 1024 * 1024,
  maxStoredChars: 200_000,
  pdfTimeoutMs: 25_000,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Limpa o texto extraído: tira caracteres de controle e colapsa espaços/linhas em excesso. */
export function normalizeText(raw: string): string {
  return (
    raw
      .replace(/\r\n?/g, '\n')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

function isPdf(bytes: Uint8Array): boolean {
  // %PDF- nos primeiros bytes
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  return head.includes('%PDF-');
}

/** Implementação real do extrator de PDF (unpdf, que roda em Deno/Edge). `importer` existe para teste. */
export function makePdfExtractor(importer: () => Promise<unknown>): PdfExtractor {
  return async (bytes) => {
    const lib = (await importer()) as {
      getDocumentProxy: (data: Uint8Array) => Promise<unknown>;
      extractText: (
        pdf: unknown,
        opts: { mergePages: true },
      ) => Promise<{ totalPages: number; text: string }>;
    };
    const pdf = await lib.getDocumentProxy(new Uint8Array(bytes));
    const { totalPages, text } = await lib.extractText(pdf, { mergePages: true });
    return { text, pages: totalPages };
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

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

type Deps = { store: Store; env: Env; pdf: PdfExtractor };

/** Garante que qualquer falha inesperada vire uma resposta JSON legível (com CORS) em vez de erro mudo. */
export async function guarded(env: Env, run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'falha desconhecida';
    return json(env, 500, { error: `Erro interno da função: ${detail.slice(0, 300)}` });
  }
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const { store, env, pdf } = deps;

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env) });
  if (req.method !== 'POST') return json(env, 405, { error: 'Método não permitido.' });

  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return json(env, 401, { error: 'Sessão ausente. Entre novamente.' });
  const user = await store.getUser(jwt);
  if (!user) return json(env, 401, { error: 'Sessão inválida ou expirada. Entre novamente.' });

  let body: { document_id?: unknown; ping?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(env, 400, { error: 'Pedido inválido.' });
  }
  if (body.ping === true) return json(env, 200, { ok: true, function: 'extract-document' });
  const documentId = typeof body.document_id === 'string' ? body.document_id : '';
  if (!UUID.test(documentId)) return json(env, 400, { error: 'Documento inválido.' });

  const doc = await store.getDocument(jwt, documentId); // passa pela RLS: só enxerga documentos da própria empresa
  if (!doc) return json(env, 404, { error: 'Documento não encontrado.' });
  const role = await store.getRole(jwt, doc.organization_id, user.id);
  if (!role) return json(env, 403, { error: 'Você não tem acesso a esta empresa.' });
  if (role === 'viewer')
    return json(env, 403, { error: 'Seu papel nesta empresa é somente leitura.' });

  const finish = async (
    status: 200 | 422,
    patch: ExtractionPatch,
    extra: Record<string, unknown> = {},
  ) => {
    await store.markDocument(doc.id, patch);
    return json(env, status, {
      document_id: doc.id,
      status: patch.extraction_status,
      ...(patch.extraction_error ? { error: patch.extraction_error } : {}),
      ...extra,
    });
  };

  const mime = doc.mime_type.toLowerCase();
  if (mime.startsWith('image/'))
    return finish(200, {
      extraction_status: 'unsupported',
      extracted_text: null,
      extraction_error:
        'Imagens ficam anexadas, mas a IA ainda não lê o conteúdo delas. Para a IA usar, anexe o PDF ou o texto equivalente.',
    });
  const isPdfMime = mime === 'application/pdf';
  const isText = mime === 'text/plain' || mime === 'text/markdown';
  if (!isPdfMime && !isText)
    return finish(200, {
      extraction_status: 'unsupported',
      extracted_text: null,
      extraction_error: 'Este tipo de arquivo ainda não é lido pela IA. Use PDF, .txt ou .md.',
    });
  if (doc.size_bytes > LIMITS.maxBytes)
    return finish(422, {
      extraction_status: 'error',
      extraction_error: 'Arquivo grande demais (máximo de 10 MB).',
    });

  const bytes = await store.download(doc.storage_path);
  if (!bytes)
    return finish(422, {
      extraction_status: 'error',
      extraction_error: 'Não foi possível abrir o arquivo enviado. Tente enviar de novo.',
    });
  if (bytes.byteLength > LIMITS.maxBytes)
    return finish(422, {
      extraction_status: 'error',
      extraction_error: 'Arquivo grande demais (máximo de 10 MB).',
    });

  let text = '';
  let pages: number | undefined;
  if (isPdfMime) {
    if (!isPdf(bytes))
      return finish(422, {
        extraction_status: 'error',
        extraction_error: 'O arquivo não parece ser um PDF válido.',
      });
    try {
      const result = await withTimeout(pdf(bytes), LIMITS.pdfTimeoutMs);
      text = result.text;
      pages = result.pages;
    } catch {
      return finish(422, {
        extraction_status: 'error',
        extraction_error:
          'Não consegui ler este PDF (pode estar protegido por senha ou corrompido). Exporte de novo ou anexe como texto.',
      });
    }
  } else {
    text = new TextDecoder('utf-8').decode(bytes);
  }

  text = normalizeText(text);
  if (text.length < 20)
    return finish(422, {
      extraction_status: 'error',
      extraction_error: isPdfMime
        ? 'Este PDF quase não tem texto (talvez seja digitalizado, só imagem). Anexe uma versão com texto selecionável ou cole o conteúdo.'
        : 'O arquivo está vazio ou quase vazio.',
    });

  const truncated = text.length > LIMITS.maxStoredChars;
  if (truncated) text = text.slice(0, LIMITS.maxStoredChars);
  return finish(
    200,
    { extraction_status: 'done', extracted_text: text, extraction_error: null },
    { chars: text.length, truncated, ...(pages ? { pages } : {}) },
  );
}

// ------------------------------------------------------------------ implementação com Supabase (Deno)
type DenoLike = {
  Deno?: {
    serve: (handler: (req: Request) => Response | Promise<Response>) => unknown;
    env: { get(key: string): string | undefined };
  };
};

async function createSupabaseStore(): Promise<Store> {
  const { createClient } = await import('npm:@supabase/supabase-js@2');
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
    async getDocument(jwt, id) {
      const { data } = await asUser(jwt)
        .from('documents')
        .select('id, organization_id, name, mime_type, size_bytes, storage_path')
        .eq('id', id)
        .maybeSingle();
      return (data as DocumentRow | null) ?? null;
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
    async download(path) {
      const { data, error } = await admin.storage.from('org-documents').download(path);
      if (error || !data) return null;
      return new Uint8Array(await data.arrayBuffer());
    },
    async markDocument(id, patch) {
      const { error } = await admin.from('documents').update(patch).eq('id', id);
      // sem isto o documento ficava "Aguardando leitura" sem explicação; agora o motivo aparece na tela
      if (error)
        throw new Error(`não foi possível gravar a leitura do documento (${error.message})`);
    },
  };
}

const maybeDeno = (globalThis as unknown as DenoLike).Deno;
if (maybeDeno?.serve) {
  let storePromise: Promise<Store> | null = null;
  const pdf = makePdfExtractor(() => import('npm:unpdf'));
  maybeDeno.serve((req: Request) => {
    const env: Env = { ALLOWED_ORIGIN: maybeDeno.env.get('ALLOWED_ORIGIN') };
    return guarded(env, async () => {
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env) });
      storePromise ??= createSupabaseStore().catch((error) => {
        storePromise = null; // tenta de novo na próxima chamada
        throw error;
      });
      return handle(req, { store: await storePromise, env, pdf });
    });
  });
}
