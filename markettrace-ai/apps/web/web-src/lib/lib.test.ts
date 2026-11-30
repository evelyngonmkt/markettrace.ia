import { describe, expect, it, vi } from 'vitest';

import {
  documentMime,
  documentPath,
  logoPath,
  pickDisplayName,
  safeFileName,
  validateDocument,
  validateLogo,
} from './files';
import { chatStorageKey, clearChat, documentSeed, loadChat, saveChat } from './chat';
import { aiChecks, dbCheck, functionCheck, writeCheck } from './diagnostics';
import {
  isRule,
  isTableLine,
  isTableSeparator,
  parseTable,
  splitTableRow,
  tokenizeInline,
} from './markdown';
import { resolveTheme } from './theme';
import { functionError } from './functions';
import { friendlyError } from './messages';
import { teamError } from './team';
import { canEditOrganization, frameworkOptions, roleLabels } from './types';

describe('canEditOrganization', () => {
  it('permite apenas o Super admin (dono)', () => {
    expect(canEditOrganization('owner')).toBe(true);
    expect(canEditOrganization('admin')).toBe(false);
    expect(canEditOrganization('member')).toBe(false);
    expect(canEditOrganization('viewer')).toBe(false);
    expect(canEditOrganization(undefined)).toBe(false);
  });
});

describe('friendlyError', () => {
  it('traduz credenciais inválidas sem expor detalhes', () => {
    expect(friendlyError({ message: 'Invalid login credentials' })).toBe(
      'E-mail ou senha incorretos.',
    );
  });
  it('traduz bloqueio por permissão', () => {
    expect(friendlyError({ code: '42501', message: 'x' })).toContain('permissão');
  });
  it('usa mensagem genérica para erros desconhecidos', () => {
    expect(friendlyError({ message: 'boom interno' })).toBe(
      'Não foi possível concluir. Tente novamente.',
    );
  });
});

describe('permissões de conteúdo', () => {
  it('só dono, admin e membro contribuem; só dono e admin aprovam', async () => {
    const { canContribute, canApproveMemory } = await import('./types');
    expect(canContribute('member')).toBe(true);
    expect(canContribute('viewer')).toBe(false);
    expect(canApproveMemory('admin')).toBe(true);
    expect(canApproveMemory('member')).toBe(false);
    expect(canApproveMemory(undefined)).toBe(false);
  });
});

describe('arquivos', () => {
  it('decide o tipo pela extensão (o navegador nem sempre informa)', () => {
    expect(documentMime({ name: 'Manual.PDF', size: 1 })).toBe('application/pdf');
    expect(documentMime({ name: 'notas.md', size: 1 })).toBe('text/markdown');
    expect(documentMime({ name: 'programa.exe', size: 1 })).toBeNull();
    expect(documentMime({ name: 'semextensao', size: 1 })).toBeNull();
  });

  it('valida documentos', () => {
    expect(validateDocument({ name: 'a.pdf', size: 1000 })).toBeNull();
    expect(validateDocument({ name: 'a.exe', size: 1000 })).toMatch(/não permitido/);
    expect(validateDocument({ name: 'a.pdf', size: 0 })).toMatch(/vazio/);
    expect(validateDocument({ name: 'a.pdf', size: 11 * 1024 * 1024 })).toMatch(/10 MB/);
    expect(validateDocument({ name: 'a.png', size: 10 }, true)).toMatch(
      /só é possível importar texto/,
    );
    expect(validateDocument({ name: 'a.txt', size: 10 }, true)).toBeNull();
  });

  it('valida a logomarca (sem SVG, por segurança)', () => {
    expect(validateLogo({ name: 'logo.png', size: 1000 })).toBeNull();
    expect(validateLogo({ name: 'logo.svg', size: 1000 })).toMatch(/PNG, JPG ou WebP/);
    expect(validateLogo({ name: 'logo.png', size: 3 * 1024 * 1024 })).toMatch(/2 MB/);
  });

  it('gera caminhos seguros começando pelo id da empresa', () => {
    expect(safeFileName('Manual da Marca — Versão Final (2).PDF')).toBe(
      'manual-da-marca-versao-final-2.pdf',
    );
    expect(safeFileName('../../etc/passwd')).toBe('etc-passwd');
    expect(safeFileName('???.pdf')).toBe('arquivo.pdf');
    expect(documentPath('org-1', 'uuid-1', 'Plano 2026.pdf')).toBe('org-1/uuid-1-plano-2026.pdf');
    expect(logoPath('org-1', 123, { name: 'Logo.PNG', size: 1 })).toBe('org-1/logo-123.png');
  });
});

describe('nome exibido', () => {
  it('usa perfil, depois cadastro, depois a parte do e-mail', () => {
    expect(pickDisplayName({ profileName: ' Evelyn ', metaName: 'X', email: 'a@b.com' })).toBe(
      'Evelyn',
    );
    expect(pickDisplayName({ profileName: null, metaName: 'Evelyn G.', email: 'a@b.com' })).toBe(
      'Evelyn G.',
    );
    expect(pickDisplayName({ email: 'evelyngon.mkt@gmail.com' })).toBe('evelyngon.mkt');
    expect(pickDisplayName({})).toBe('Minha conta');
  });
});

describe('métodos da IA', () => {
  it('tem os 12 métodos além da opção livre, com ids únicos', () => {
    const ids = frameworkOptions.map((option) => option.id);
    expect(ids).toHaveLength(13);
    expect(new Set(ids).size).toBe(13);
    expect(ids).toContain('5w2h');
    expect(ids).toContain('brand_equity');
  });
});

describe('diagnóstico', () => {
  const base = { id: 'x', group: 'Banco de dados' as const, label: 'x' };

  it('coluna ou tabela ausente vira instrução de SQL', () => {
    expect(dbCheck(base, null, 'rode').status).toBe('ok');
    const missing = dbCheck(
      base,
      { code: 'PGRST204', message: "Could not find the 'analysis_status' column" },
      'Rode o 0005',
    );
    expect(missing).toMatchObject({ status: 'fail', fix: 'Rode o 0005' });
    expect(
      dbCheck(base, { code: '42P01', message: 'relation does not exist' }, 'r').detail,
    ).toMatch(/atualizar o banco/);
    expect(dbCheck(base, { code: '57014', message: 'timeout' }, 'r').detail).toMatch(/erro/);
  });

  it('classifica funções: ausente, falhou ao iniciar, recusada e inacessível', () => {
    expect(functionCheck('run-brief', 'x', { kind: 'ok', data: {} }).status).toBe('ok');
    expect(functionCheck('run-brief', 'x', { kind: 'missing' }).detail).toMatch(/Não existe/);
    expect(functionCheck('run-brief', 'x', { kind: 'crash', status: 500 }).fix).toMatch(/Logs/);
    expect(
      functionCheck('run-brief', 'x', { kind: 'refused', status: 401, message: 'Sessão' }).detail,
    ).toMatch(/401/);
    expect(functionCheck('run-brief', 'x', { kind: 'unreachable' }).fix).toMatch(/Edge Functions/);
  });

  it('interpreta secrets e o teste do modelo', () => {
    const miss = aiChecks({
      kind: 'ok',
      data: { ai_configured: false, missing_secrets: ['AI_API_KEY'] },
    });
    expect(miss[0]!.detail).toContain('AI_API_KEY');
    expect(aiChecks({ kind: 'ok', data: { ai_configured: true, model_ok: true } })[0]!.status).toBe(
      'ok',
    );
    expect(
      aiChecks({
        kind: 'ok',
        data: { ai_configured: true, model_ok: false, model_error: 'HTTP 401' },
      })[0]!.fix,
    ).toMatch(/chave/);
    expect(
      aiChecks({
        kind: 'ok',
        data: { ai_configured: true, model_ok: false, model_error: 'HTTP 404' },
      })[0]!.fix,
    ).toMatch(/AI_MODEL/);
    expect(aiChecks({ kind: 'missing' })).toEqual([]);
  });
});

describe('functionError', () => {
  const http = (status: number, body: string) => ({
    name: 'FunctionsHttpError',
    context: new Response(body, { status }),
  });
  it('usa a mensagem da própria função quando existe', async () => {
    expect(await functionError(http(429, '{"error":"Limite diário"}'))).toBe('Limite diário');
  });
  it('explica função inexistente, falha interna e rede', async () => {
    expect(await functionError(http(404, '{"code":"NOT_FOUND"}'))).toMatch(/não foi encontrada/);
    expect(await functionError(http(500, 'Internal Server Error'))).toMatch(/falhou ao iniciar/);
    expect(await functionError({ name: 'FunctionsFetchError' })).toMatch(/Verificar sistema/);
    expect(await functionError(new Error('x'), 'padrão')).toBe('padrão');
  });
});

describe('friendlyError (banco desatualizado)', () => {
  it('orienta a rodar o SQL quando falta coluna', () => {
    expect(
      friendlyError({ code: 'PGRST204', message: "Could not find the 'analysis_status' column" }),
    ).toMatch(/Verificar sistema/);
    expect(friendlyError({ code: '23502', message: 'null value in column "finding"' })).toMatch(
      /0005/,
    );
  });
});

describe('diagnóstico de gravação das funções (0007)', () => {
  it('avisa quais tabelas a função não consegue gravar e manda rodar o 0007', () => {
    const bad = writeCheck({
      db: { briefs: 'permission denied for table briefs', documents: null, research_sources: null },
    });
    expect(bad[0]).toMatchObject({ status: 'fail', id: 'fn-db-write' });
    expect(bad[0]!.detail).toContain('briefs');
    expect(bad[0]!.fix).toContain('0007');
    const ok = writeCheck({ db: { briefs: null, documents: null, research_sources: null } });
    expect(ok[0]!.status).toBe('ok');
    expect(writeCheck({})).toEqual([]);
  });
  it('aiChecks junta gravação e modelo; erro 500 da função mostra o motivo', () => {
    const checks = aiChecks({
      kind: 'ok',
      data: { ai_configured: true, model_ok: true, db: { briefs: 'permission denied' } },
    });
    expect(checks.map((c) => c.id)).toEqual(['fn-db-write', 'ai-model']);
    const crash = functionCheck('analyze-source', 'X', {
      kind: 'crash',
      status: 500,
      message: 'Erro interno da função: permission denied for table research_sources',
    });
    expect(crash.detail).toContain('permission denied');
    expect(crash.fix).toContain('0007');
  });
});

describe('tabelas Markdown', () => {
  const table = ['| O quê | Quem |', '|---|:---:|', '| Post | Ana |', '| Reels |'];
  it('reconhece linhas e separadores de tabela', () => {
    expect(isTableLine('| a | b |')).toBe(true);
    expect(isTableLine('texto | com barra')).toBe(false);
    expect(isTableSeparator('|---|:---:|')).toBe(true);
    expect(isTableSeparator('| a | b |')).toBe(false);
    expect(splitTableRow('| a | b |')).toEqual(['a', 'b']);
  });
  it('monta cabeçalho e linhas, completando células que faltam', () => {
    expect(parseTable(table)).toEqual({
      head: ['O quê', 'Quem'],
      rows: [
        ['Post', 'Ana'],
        ['Reels', ''],
      ],
    });
    expect(parseTable(['| a | b |', '| 1 | 2 |'])).toBeNull();
  });
});

describe('conversa com a IA', () => {
  const fakeStorage = () => {
    const data = new Map<string, string>();
    return {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
  };
  it('guarda e recupera o histórico por empresa e usuário, ignorando dados inválidos', () => {
    vi.stubGlobal('window', { localStorage: fakeStorage() });
    const key = chatStorageKey('org-1', 'user-1');
    expect(key).not.toBe(chatStorageKey('org-2', 'user-1'));
    expect(loadChat(key)).toEqual([]);
    const msgs = [
      { id: '1', role: 'user' as const, content: 'Oi', at: 1 },
      { id: '2', role: 'assistant' as const, content: 'Olá!', at: 2 },
    ];
    saveChat(key, msgs);
    expect(loadChat(key)).toEqual(msgs);
    window.localStorage.setItem(
      key,
      JSON.stringify([{ role: 'system', content: 'x', id: '9' }, 5]),
    );
    expect(loadChat(key)).toEqual([]);
    window.localStorage.setItem(key, '{quebrado');
    expect(loadChat(key)).toEqual([]);
    saveChat(key, msgs);
    clearChat(key);
    expect(loadChat(key)).toEqual([]);
    vi.unstubAllGlobals();
  });
  it('não quebra quando o navegador não permite armazenar', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => {
          throw new Error('bloqueado');
        },
        setItem: () => {
          throw new Error('bloqueado');
        },
        removeItem: () => {
          throw new Error('bloqueado');
        },
      },
    });
    expect(loadChat('k')).toEqual([]);
    expect(() => saveChat('k', [])).not.toThrow();
    expect(() => clearChat('k')).not.toThrow();
    vi.unstubAllGlobals();
  });
  it('a mensagem automática do documento cita o nome e o tipo, sem aspas quebrando o texto', () => {
    const seed = documentSeed('Plano "5W2H"\nMCI.pdf', 'reference');
    expect(seed).toContain('um documento de apoio');
    expect(seed).toContain('Plano  5W2H  MCI.pdf');
    expect(seed).toContain('o que você entendeu');
    expect(documentSeed('Manual.pdf', 'brand_manual')).toContain('o manual da marca');
  });
});

describe('texto da IA (Markdown)', () => {
  it('reconhece linhas horizontais sem confundir com listas', () => {
    expect(isRule('---')).toBe(true);
    expect(isRule('***')).toBe(true);
    expect(isRule('- - -')).toBe(true);
    expect(isRule('- item')).toBe(false);
    expect(isRule('--')).toBe(false);
  });
  it('separa negrito, itálico e código sem HTML', () => {
    expect(tokenizeInline('Veja **isto** e *aquilo* e `x`.')).toEqual([
      { type: 'text', value: 'Veja ' },
      { type: 'strong', value: 'isto' },
      { type: 'text', value: ' e ' },
      { type: 'em', value: 'aquilo' },
      { type: 'text', value: ' e ' },
      { type: 'code', value: 'x' },
      { type: 'text', value: '.' },
    ]);
    expect(tokenizeInline('*Posso ajudar a montar o Kit?*')).toEqual([
      { type: 'em', value: 'Posso ajudar a montar o Kit?' },
    ]);
    expect(tokenizeInline('snake_case_nome fica intacto')).toEqual([
      { type: 'text', value: 'snake_case_nome fica intacto' },
    ]);
    expect(tokenizeInline('<script>x</script>')).toEqual([
      { type: 'text', value: '<script>x</script>' },
    ]);
  });
});

describe('tema claro e escuro', () => {
  it('a escolha salva vence; sem ela segue o sistema', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme(null, true)).toBe('dark');
    expect(resolveTheme(null, false)).toBe('light');
    expect(resolveTheme('azul', false)).toBe('light');
  });
});

describe('equipe', () => {
  it('nomeia os quatro níveis', () => {
    expect(Object.values(roleLabels)).toEqual(['Super admin', 'Admin', 'Editor', 'Leitor']);
  });
  it('mostra a mensagem em português do banco e traduz o resto', () => {
    expect(teamError({ message: 'Esta pessoa já faz parte da equipe.', code: '23505' })).toBe(
      'Esta pessoa já faz parte da equipe.',
    );
    expect(teamError({ message: 'Failed to fetch' })).toBe(
      'Sem conexão com o servidor. Verifique sua internet e tente de novo.',
    );
    expect(
      teamError({ message: 'function public.invite_member does not exist', code: '42883' }),
    ).toMatch(/0008/);
  });
});
