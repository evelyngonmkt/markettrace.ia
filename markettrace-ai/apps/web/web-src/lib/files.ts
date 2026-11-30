/** Regras de arquivos enviados (documentos e logomarca). Espelham os limites dos buckets do Supabase. */
export const MAX_DOC_BYTES = 10 * 1024 * 1024;
export const MAX_LOGO_BYTES = 2 * 1024 * 1024;

const DOC_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};
const LOGO_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

export const DOCUMENT_ACCEPT = '.pdf,.txt,.md,.markdown,.png,.jpg,.jpeg,.webp';
export const TEXT_DOCUMENT_ACCEPT = '.pdf,.txt,.md,.markdown';
export const LOGO_ACCEPT = '.png,.jpg,.jpeg,.webp';

type FileLike = { name: string; size: number };

export function fileExtension(name: string): string {
  const match = /\.([A-Za-z0-9]+)$/.exec(name.trim());
  return match ? match[1]!.toLowerCase() : '';
}

/** O tipo do navegador nem sempre vem (ex.: .md); por isso o tipo é decidido pela extensão. */
export function documentMime(file: FileLike): string | null {
  return DOC_TYPES[fileExtension(file.name)] ?? null;
}
export function logoMime(file: FileLike): string | null {
  return LOGO_TYPES[fileExtension(file.name)] ?? null;
}

export function validateDocument(file: FileLike, textOnly = false): string | null {
  const mime = documentMime(file);
  if (!mime) return 'Tipo de arquivo não permitido. Use PDF, .txt, .md, PNG, JPG ou WebP.';
  if (textOnly && mime.startsWith('image/'))
    return 'Aqui só é possível importar texto: use PDF, .txt ou .md.';
  if (file.size <= 0) return 'O arquivo está vazio.';
  if (file.size > MAX_DOC_BYTES) return 'O arquivo é grande demais (máximo de 10 MB).';
  return null;
}

export function validateLogo(file: FileLike): string | null {
  if (!logoMime(file)) return 'A logomarca precisa ser PNG, JPG ou WebP.';
  if (file.size <= 0) return 'O arquivo está vazio.';
  if (file.size > MAX_LOGO_BYTES) return 'A logomarca é grande demais (máximo de 2 MB).';
  return null;
}

/** Nome seguro para o caminho no Storage (sem acentos, espaços ou símbolos). */
export function safeFileName(name: string): string {
  const ext = fileExtension(name);
  const base = name
    .replace(/\.[A-Za-z0-9]+$/, '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${base || 'arquivo'}${ext ? `.${ext}` : ''}`;
}

export function documentPath(orgId: string, uniqueId: string, name: string): string {
  return `${orgId}/${uniqueId}-${safeFileName(name)}`;
}
export function logoPath(orgId: string, stamp: number, file: FileLike): string {
  return `${orgId}/logo-${stamp}.${fileExtension(file.name)}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Nome exibido no app: nome do perfil → nome do cadastro → parte do e-mail antes do @. */
export function pickDisplayName(input: {
  profileName?: string | null;
  metaName?: string | null;
  email?: string | null;
}): string {
  const fromProfile = input.profileName?.trim();
  if (fromProfile) return fromProfile;
  const fromMeta = input.metaName?.trim();
  if (fromMeta) return fromMeta;
  const local = input.email?.split('@')[0]?.trim();
  return local || 'Minha conta';
}
