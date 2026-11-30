import { supabase } from './supabase';

export type Check = {
  id: string;
  group: 'Banco de dados' | 'Arquivos' | 'Funções de IA';
  label: string;
  status: 'ok' | 'fail' | 'warn';
  detail: string;
  fix?: string;
};

type DbError = { code?: string; message?: string } | null;

/** Traduz um erro do banco numa dica: tabela/coluna ausente significa que falta rodar o SQL da etapa. */
export function dbCheck(
  base: Pick<Check, 'id' | 'group' | 'label'>,
  error: DbError,
  missingFix: string,
): Check {
  if (!error) return { ...base, status: 'ok', detail: 'Pronto.' };
  const text = `${error.message ?? ''}`.toLowerCase();
  const missing =
    ['42P01', '42703', 'PGRST204', 'PGRST205'].includes(error.code ?? '') ||
    text.includes('does not exist') ||
    text.includes('could not find');
  return {
    ...base,
    status: 'fail',
    detail: missing ? 'Falta atualizar o banco.' : 'O banco respondeu com erro.',
    fix: missing
      ? missingFix
      : 'Tente de novo; se persistir, envie esta mensagem a quem mantém o app.',
  };
}

export type Probe =
  | { kind: 'ok'; data: Record<string, unknown> }
  | { kind: 'missing' }
  | { kind: 'crash'; status: number; message?: string }
  | { kind: 'unreachable' }
  | { kind: 'refused'; status: number; message: string };

/** Chama a função com { ping: true } e classifica o que veio. */
export async function probeFunction(name: string, body: Record<string, unknown>): Promise<Probe> {
  if (!supabase) return { kind: 'unreachable' };
  const { data, error } = await supabase.functions.invoke(name, { body: { ping: true, ...body } });
  if (!error) return { kind: 'ok', data: (data ?? {}) as Record<string, unknown> };
  const errName = (error as { name?: string }).name ?? '';
  const context = (error as { context?: Response }).context;
  if (context && typeof context.status === 'number') {
    if (context.status === 404) return { kind: 'missing' };
    let message = '';
    try {
      message = ((await context.json()) as { error?: string }).error ?? '';
    } catch {
      /* sem corpo legível */
    }
    if (context.status >= 500)
      return { kind: 'crash', status: context.status, ...(message ? { message } : {}) };
    return { kind: 'refused', status: context.status, message };
  }
  if (errName === 'FunctionsFetchError' || errName === 'FunctionsRelayError')
    return { kind: 'unreachable' };
  return { kind: 'unreachable' };
}

const fnBase = { group: 'Funções de IA' as const };

export function functionCheck(name: string, label: string, probe: Probe): Check {
  const base = { ...fnBase, id: `fn-${name}`, label };
  switch (probe.kind) {
    case 'ok':
      return { ...base, status: 'ok', detail: 'No ar.' };
    case 'missing':
      return {
        ...base,
        status: 'fail',
        detail: 'Não existe no Supabase.',
        fix: `Crie a função "${name}" em Edge Functions (nome exato), cole o código de supabase/functions/${name}/index.ts e desligue "Verify JWT".`,
      };
    case 'crash':
      return {
        ...base,
        status: 'fail',
        detail: probe.message
          ? `Respondeu com erro: ${probe.message}`
          : `Existe, mas falhou ao iniciar (HTTP ${probe.status}).`,
        fix: probe.message
          ? 'Se citar permissão negada, rode o SQL 0007 no SQL Editor. Outros erros: confira Edge Functions → Logs.'
          : `Abra Edge Functions → ${name} → Logs. Confirme que colou o código inteiro, sem sobras, e publique de novo.`,
      };
    case 'refused':
      return {
        ...base,
        status: 'fail',
        detail: `A função recusou a chamada (HTTP ${probe.status})${probe.message ? `: ${probe.message}` : ''}.`,
        fix: 'Se for erro de sessão, saia e entre de novo. Confirme também que "Verify JWT" está desligado.',
      };
    default:
      return {
        ...base,
        status: 'fail',
        detail: 'Não consegui falar com a função.',
        fix: `Ela provavelmente não foi criada ou deu erro ao iniciar. Verifique "${name}" em Edge Functions.`,
      };
  }
}

/** O run-brief testa se as funções conseguem gravar nas tabelas (sem gravar nada de verdade). */
export function writeCheck(data: Record<string, unknown>): Check[] {
  const db = data.db;
  if (!db || typeof db !== 'object') return [];
  const failed = Object.entries(db as Record<string, string | null>).filter(([, v]) => v);
  const base = { ...fnBase, id: 'fn-db-write', label: 'Gravação das funções no banco (0007)' };
  if (failed.length === 0)
    return [{ ...base, status: 'ok', detail: 'As funções conseguem gravar.' }];
  return [
    {
      ...base,
      status: 'fail',
      detail: `Sem permissão para gravar em: ${failed.map(([t]) => t).join(', ')}. (${failed[0]?.[1]})`,
      fix: 'Rode o SQL 0007 no SQL Editor. Ele libera a gravação das funções; sem isso a análise não é salva e o documento não é lido.',
    },
  ];
}

/** Resultado extra do ping do run-brief: secrets, gravação no banco e teste real do modelo. */
export function aiChecks(probe: Probe): Check[] {
  if (probe.kind !== 'ok') return [];
  return [...writeCheck(probe.data), ...modelChecks(probe.data)];
}

function modelChecks(data: Record<string, unknown>): Check[] {
  const base = { ...fnBase };
  const missing = Array.isArray(data.missing_secrets) ? (data.missing_secrets as string[]) : [];
  if (data.ai_configured === false)
    return [
      {
        ...base,
        id: 'ai-secrets',
        label: 'Configuração da IA (Secrets)',
        status: 'fail',
        detail: `Faltam: ${missing.join(', ')}.`,
        fix: 'Em Edge Functions → Secrets, crie os que faltam (AI_BASE_URL, AI_API_KEY, AI_MODEL).',
      },
    ];
  if (data.model_ok === true)
    return [
      {
        ...base,
        id: 'ai-model',
        label: 'Resposta do modelo de IA',
        status: 'ok',
        detail: 'O modelo respondeu.',
      },
    ];
  const reason = String(data.model_error ?? 'sem resposta');
  const hint =
    reason.includes('401') || reason.includes('403')
      ? 'A chave (AI_API_KEY) foi recusada. Confira se está correta e ativa.'
      : reason.includes('404')
        ? 'URL ou modelo não encontrados. Confira AI_BASE_URL e AI_MODEL.'
        : reason.includes('429')
          ? 'Limite ou crédito esgotado no provedor.'
          : 'Confira AI_BASE_URL, AI_API_KEY e AI_MODEL, e se o provedor está no ar.';
  return [
    {
      ...base,
      id: 'ai-model',
      label: 'Resposta do modelo de IA',
      status: 'fail',
      detail: `O provedor respondeu: ${reason}.`,
      fix: hint,
    },
  ];
}

export async function runDiagnostics(orgId: string | undefined): Promise<Check[]> {
  const client = supabase;
  if (!client) return [];
  const db = 'Banco de dados' as const;
  const files = 'Arquivos' as const;
  const results: Check[] = [];

  const q = async (table: string, columns: string) => {
    const { error } = await client.from(table).select(columns).limit(1);
    return error as DbError;
  };
  results.push(
    dbCheck(
      { id: 'db-base', group: db, label: 'Memória, análises e relatórios (0004)' },
      (await q('memory_items', 'id')) ?? (await q('briefs', 'id')) ?? (await q('reports', 'id')),
      'Rode o SQL 0004 (memória, briefs e relatórios) no SQL Editor.',
    ),
    dbCheck(
      { id: 'db-0005', group: db, label: 'Análise de fontes por link (0005)' },
      await q('research_sources', 'id, analysis_status, analysis_markdown'),
      'Rode o SQL 0005 (análise de fontes) no SQL Editor. Sem ele, registrar fonte falha.',
    ),
    dbCheck(
      { id: 'db-0006', group: db, label: 'Documentos e logomarca (0006)' },
      (await q('documents', 'id, extraction_status')) ??
        (await q('organizations', 'id, logo_path')),
      'Rode o SQL 0006 (logomarca e documentos) no SQL Editor.',
    ),
  );

  for (const bucket of ['org-documents', 'org-logos']) {
    const { error } = await client.storage.from(bucket).list(orgId ?? '', { limit: 1 });
    results.push({
      id: `bucket-${bucket}`,
      group: files,
      label:
        bucket === 'org-documents' ? 'Armazenamento de documentos' : 'Armazenamento da logomarca',
      status: error ? 'fail' : 'ok',
      detail: error ? 'Espaço de arquivos não encontrado ou sem permissão.' : 'Pronto.',
      ...(error
        ? { fix: 'Rode o SQL 0006: ele cria os espaços de arquivos e as permissões.' }
        : {}),
    });
  }

  const [brief, analyze, extract] = await Promise.all([
    probeFunction('run-brief', { probe_model: true, probe_db: true }),
    probeFunction('analyze-source', {}),
    probeFunction('extract-document', {}),
  ]);
  results.push(
    functionCheck('run-brief', 'Inteligência (run-brief)', brief),
    ...aiChecks(brief),
    functionCheck('analyze-source', 'Análise de fontes (analyze-source)', analyze),
    functionCheck('extract-document', 'Leitura de documentos (extract-document)', extract),
  );
  return results;
}
