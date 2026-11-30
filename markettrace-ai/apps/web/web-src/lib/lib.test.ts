import { describe, expect, it } from 'vitest';

import {
  documentMime,
  documentPath,
  logoPath,
  pickDisplayName,
  safeFileName,
  validateDocument,
  validateLogo,
} from './files';
import { friendlyError } from './messages';
import { canEditOrganization, frameworkOptions } from './types';

describe('canEditOrganization', () => {
  it('permite apenas dono e administrador', () => {
    expect(canEditOrganization('owner')).toBe(true);
    expect(canEditOrganization('admin')).toBe(true);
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
