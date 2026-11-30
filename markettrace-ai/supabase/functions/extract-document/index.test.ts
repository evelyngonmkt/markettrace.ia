import { describe, expect, it, vi } from 'vitest';

import {
  guarded,
  handle,
  makePdfExtractor,
  normalizeText,
  type DocumentRow,
  type ExtractionPatch,
  type PdfExtractor,
  type Role,
  type Store,
} from './index';

const DOC = '33333333-3333-4333-8333-333333333333';
const ORG = '11111111-1111-4111-8111-111111111111';
const enc = (s: string) => new TextEncoder().encode(s);
const goodText = 'Manual da marca: tom de voz direto e acolhedor, cor principal roxa. '.repeat(3);

function makeStore(opts: {
  user?: boolean;
  doc?: Partial<DocumentRow> | null;
  role?: Role | null;
  bytes?: Uint8Array | null;
}) {
  const marks: ExtractionPatch[] = [];
  const doc: DocumentRow | null =
    opts.doc === null
      ? null
      : {
          id: DOC,
          organization_id: ORG,
          name: 'manual.pdf',
          mime_type: 'application/pdf',
          size_bytes: 1000,
          storage_path: `${ORG}/x-manual.pdf`,
          ...opts.doc,
        };
  const store: Store = {
    getUser: async () => (opts.user === false ? null : { id: 'u1' }),
    getDocument: async () => doc,
    getRole: async () => (opts.role === undefined ? 'member' : opts.role),
    download: vi.fn(async () => (opts.bytes === undefined ? enc('%PDF-1.4 conteudo') : opts.bytes)),
    markDocument: async (_id, patch) => {
      marks.push(patch);
    },
  };
  return { store, marks };
}

const okPdf: PdfExtractor = async () => ({ text: goodText, pages: 3 });
const call = (store: Store, pdf: PdfExtractor = okPdf, body: unknown = { document_id: DOC }) =>
  handle(
    new Request('https://f.test', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt' },
      body: JSON.stringify(body),
    }),
    { store, env: {}, pdf },
  );

describe('normalizeText', () => {
  it('limpa controles e colapsa excessos', () => {
    expect(normalizeText('a\u0000b   c\r\n\n\n\nd ')).toBe('a b c\n\nd');
  });
});

describe('extract-document', () => {
  it('extrai PDF e grava o texto', async () => {
    const { store, marks } = makeStore({});
    const res = await call(store);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ status: 'done', pages: 3, truncated: false });
    expect(marks[0]).toMatchObject({ extraction_status: 'done' });
    expect(marks[0]!.extracted_text).toContain('tom de voz');
  });

  it('lê .txt e .md direto', async () => {
    const { store, marks } = makeStore({
      doc: { mime_type: 'text/markdown', name: 'a.md' },
      bytes: enc('# Título\n\n' + goodText),
    });
    const pdf = vi.fn(okPdf);
    const res = await call(store, pdf);
    expect(res.status).toBe(200);
    expect(pdf).not.toHaveBeenCalled();
    expect(marks[0]!.extracted_text).toContain('# Título');
  });

  it('imagem fica como não suportada (sem erro)', async () => {
    const { store, marks } = makeStore({ doc: { mime_type: 'image/png', name: 'manual.png' } });
    const res = await call(store);
    expect(res.status).toBe(200);
    expect(marks[0]).toMatchObject({ extraction_status: 'unsupported' });
    expect(store.download).not.toHaveBeenCalled();
  });

  it('tipo desconhecido não é lido', async () => {
    const { store, marks } = makeStore({ doc: { mime_type: 'application/zip' } });
    await call(store);
    expect(marks[0]).toMatchObject({ extraction_status: 'unsupported' });
  });

  it('rejeita arquivo que diz ser PDF mas não é', async () => {
    const { store, marks } = makeStore({ bytes: enc('MZ isto é um executável') });
    const res = await call(store);
    expect(res.status).toBe(422);
    expect(marks[0]).toMatchObject({ extraction_status: 'error' });
  });

  it('PDF sem texto (digitalizado) dá erro explicando', async () => {
    const { store, marks } = makeStore({});
    const res = await call(store, async () => ({ text: '  \n ', pages: 2 }));
    const body = await res.json();
    expect(res.status).toBe(422);
    expect(body.error).toMatch(/digitalizado/);
    expect(marks[0]!.extracted_text).toBeUndefined();
  });

  it('erro do extrator (PDF corrompido/com senha) é traduzido', async () => {
    const { store, marks } = makeStore({});
    const res = await call(store, async () => {
      throw new Error('InvalidPDFException: detalhe interno');
    });
    const body = await res.json();
    expect(res.status).toBe(422);
    expect(body.error).not.toMatch(/InvalidPDF/);
    expect(marks[0]).toMatchObject({ extraction_status: 'error' });
  });

  it('trunca texto muito longo', async () => {
    const { store, marks } = makeStore({});
    const res = await call(store, async () => ({ text: 'palavra '.repeat(40_000), pages: 99 }));
    const body = await res.json();
    expect(body.truncated).toBe(true);
    expect(marks[0]!.extracted_text!.length).toBe(200_000);
  });

  it('arquivo baixado acima do limite é recusado', async () => {
    const { store } = makeStore({ bytes: new Uint8Array(10 * 1024 * 1024 + 1) });
    const res = await call(store);
    expect(res.status).toBe(422);
  });

  it('arquivo ausente no Storage', async () => {
    const { store, marks } = makeStore({ bytes: null });
    const res = await call(store);
    expect(res.status).toBe(422);
    expect(marks[0]).toMatchObject({ extraction_status: 'error' });
  });

  it('exige sessão, id válido, acesso e papel que pode escrever', async () => {
    expect((await call(makeStore({ user: false }).store)).status).toBe(401);
    expect((await call(makeStore({}).store, okPdf, { document_id: 'x' })).status).toBe(400);
    expect((await call(makeStore({ doc: null }).store)).status).toBe(404);
    expect((await call(makeStore({ role: null }).store)).status).toBe(403);
    const viewer = makeStore({ role: 'viewer' });
    expect((await call(viewer.store)).status).toBe(403);
    expect(viewer.store.download).not.toHaveBeenCalled();
    const noAuth = await handle(new Request('https://f.test', { method: 'POST', body: '{}' }), {
      store: makeStore({}).store,
      env: {},
      pdf: okPdf,
    });
    expect(noAuth.status).toBe(401);
  });

  it('OPTIONS e métodos errados', async () => {
    const { store } = makeStore({});
    const opt = await handle(new Request('https://f.test', { method: 'OPTIONS' }), {
      store,
      env: { ALLOWED_ORIGIN: 'https://app.test' },
      pdf: okPdf,
    });
    expect(opt.status).toBe(204);
    expect(opt.headers.get('Access-Control-Allow-Origin')).toBe('https://app.test');
    const get = await handle(new Request('https://f.test'), { store, env: {}, pdf: okPdf });
    expect(get.status).toBe(405);
  });
});

describe('ping', () => {
  it('responde ok para usuário autenticado e não toca no documento', async () => {
    const { store } = makeStore({});
    const res = await call(store, okPdf, { ping: true });
    expect(await res.json()).toMatchObject({ ok: true, function: 'extract-document' });
    expect(store.download).not.toHaveBeenCalled();
  });
});

describe('makePdfExtractor', () => {
  it('encadeia getDocumentProxy e extractText da biblioteca', async () => {
    const getDocumentProxy = vi.fn(async () => ({ proxy: true }));
    const extractText = vi.fn(async () => ({ totalPages: 2, text: 'ola' }));
    const extractor = makePdfExtractor(async () => ({ getDocumentProxy, extractText }));
    expect(await extractor(enc('%PDF'))).toEqual({ text: 'ola', pages: 2 });
    expect(extractText).toHaveBeenCalledWith({ proxy: true }, { mergePages: true });
  });
});

describe('falhas inesperadas', () => {
  it('guarded transforma exceção em JSON legível com CORS (em vez de erro mudo)', async () => {
    const res = await guarded({ ALLOWED_ORIGIN: 'https://app.example' }, async () => {
      throw new Error('permission denied for table x');
    });
    expect(res.status).toBe(500);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example');
    expect((await res.json()).error).toContain('permission denied for table x');
  });
});
