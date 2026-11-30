import { documentMime, documentPath, validateDocument } from './files';
import { functionError } from './functions';
import { friendlyError } from './messages';
import { supabase } from './supabase';
import type { DocumentKind, DocumentRecord } from './types';

export const DOCUMENT_COLUMNS =
  'id, kind, name, mime_type, size_bytes, storage_path, extraction_status, extraction_error, use_in_ai, created_by, created_at';
const BUCKET = 'org-documents';

export type UploadResult = {
  doc: DocumentRecord | null;
  error: string | null;
  warning: string | null;
};

/** Pede à Edge Function para ler o texto do documento. Devolve aviso se a função não respondeu. */
export async function extractDocument(documentId: string): Promise<string | null> {
  if (!supabase) return 'O acesso ainda não foi configurado.';
  const { error } = await supabase.functions.invoke('extract-document', {
    body: { document_id: documentId },
  });
  if (!error) return null;
  return functionError(error, 'Não foi possível pedir a leitura do arquivo agora.');
}

export async function fetchDocument(id: string): Promise<DocumentRecord | null> {
  if (!supabase) return null;
  const { data } = await supabase
    .from('documents')
    .select(DOCUMENT_COLUMNS)
    .eq('id', id)
    .maybeSingle();
  return (data as DocumentRecord | null) ?? null;
}

export async function uploadDocument(input: {
  orgId: string;
  userId: string;
  file: File;
  kind: DocumentKind;
  useInAi?: boolean;
  textOnly?: boolean;
}): Promise<UploadResult> {
  if (!supabase) return { doc: null, error: 'O acesso ainda não foi configurado.', warning: null };
  const { orgId, userId, file, kind } = input;
  const invalid = validateDocument(file, input.textOnly);
  if (invalid) return { doc: null, error: invalid, warning: null };
  const mime = documentMime(file)!;
  const path = documentPath(orgId, crypto.randomUUID(), file.name);

  const up = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { contentType: mime, upsert: false });
  if (up.error) return { doc: null, error: friendlyError(up.error), warning: null };

  const ins = await supabase
    .from('documents')
    .insert({
      organization_id: orgId,
      kind,
      name: file.name.slice(0, 200),
      mime_type: mime,
      size_bytes: file.size,
      storage_path: path,
      use_in_ai: input.useInAi ?? true,
      created_by: userId,
    })
    .select(DOCUMENT_COLUMNS)
    .single();
  if (ins.error || !ins.data) {
    await supabase.storage.from(BUCKET).remove([path]); // não deixa arquivo órfão
    return { doc: null, error: friendlyError(ins.error), warning: null };
  }
  const created = ins.data as DocumentRecord;

  const warning = await extractDocument(created.id);
  const fresh = (await fetchDocument(created.id)) ?? created;
  // se a função respondeu erro mas gravou o motivo no documento, o motivo aparece na lista
  return {
    doc: fresh,
    error: null,
    warning: fresh.extraction_status === 'pending' ? warning : null,
  };
}

export async function removeDocument(doc: DocumentRecord): Promise<string | null> {
  if (!supabase) return 'O acesso ainda não foi configurado.';
  const { data, error } = await supabase.from('documents').delete().eq('id', doc.id).select('id');
  if (error) return friendlyError(error);
  if (!data || data.length === 0) return 'Você não tem permissão para excluir este documento.';
  await supabase.storage.from(BUCKET).remove([doc.storage_path]); // a linha já foi apagada; o arquivo é órfão
  return null;
}

export async function openDocument(doc: DocumentRecord): Promise<string | null> {
  if (!supabase) return 'O acesso ainda não foi configurado.';
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(doc.storage_path, 60, { download: doc.name });
  if (error || !data) return friendlyError(error);
  window.open(data.signedUrl, '_blank', 'noopener');
  return null;
}

export async function fetchExtractedText(id: string): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase
    .from('documents')
    .select('extracted_text')
    .eq('id', id)
    .maybeSingle();
  return (data as { extracted_text: string | null } | null)?.extracted_text ?? null;
}
