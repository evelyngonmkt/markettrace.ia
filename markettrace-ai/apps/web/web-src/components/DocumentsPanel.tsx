import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';

import { useAuth } from '../auth/AuthContext';
import { FileText } from './icons';
import { EmptyState, FormMessage, StatusPill } from './ui';
import { DOCUMENT_ACCEPT, formatBytes } from '../lib/files';
import {
  DOCUMENT_COLUMNS,
  extractDocument,
  fetchDocument,
  openDocument,
  removeDocument,
  uploadDocument,
} from '../lib/documents';
import { documentSeed } from '../lib/chat';
import { friendlyError } from '../lib/messages';
import { supabase } from '../lib/supabase';
import {
  canApproveMemory,
  canContribute,
  type DocumentKind,
  type DocumentRecord,
} from '../lib/types';
import { useOrg } from '../org/OrgContext';

function statusPill(doc: DocumentRecord) {
  switch (doc.extraction_status) {
    case 'done':
      return <StatusPill tone="green">Lido pela IA</StatusPill>;
    case 'pending':
      return <StatusPill tone="violet">Aguardando leitura</StatusPill>;
    case 'unsupported':
      return <StatusPill tone="neutral">Anexado (não lido)</StatusPill>;
    default:
      return <StatusPill tone="neutral">Falha na leitura</StatusPill>;
  }
}

export const kindLabels: Record<DocumentKind, string> = {
  brand_manual: 'Manual da marca',
  reference: 'Projeto ou apoio',
  report_source: 'Importado',
};

export function DocumentsPanel({
  eyebrow,
  title,
  description,
  emptyTitle,
  emptyDescription,
}: {
  eyebrow: string;
  title: string;
  description: string;
  emptyTitle: string;
  emptyDescription: string;
}) {
  const { current } = useOrg();
  const { user } = useAuth();
  const orgId = current?.organization.id;
  const role = current?.role;
  const input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const [docs, setDocs] = useState<DocumentRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canUpload = canContribute(role);
  const [uploadKind, setUploadKind] = useState<DocumentKind>('reference');
  const canManual = canApproveMemory(role);
  const canChange = (doc: DocumentRecord) =>
    canApproveMemory(role) ||
    (doc.created_by === user?.id && doc.kind !== 'brand_manual' && canContribute(role));

  const load = useCallback(async () => {
    if (!supabase || !orgId) return;
    const { data, error: err } = await supabase
      .from('documents')
      .select(DOCUMENT_COLUMNS)
      .eq('organization_id', orgId)
      .in('kind', ['brand_manual', 'reference'])
      .order('created_at', { ascending: false });
    if (err) setError(friendlyError(err));
    else setDocs((data ?? []) as DocumentRecord[]);
  }, [orgId]);

  useEffect(() => {
    setDocs(null);
    setError(null);
    setInfo(null);
    void load();
  }, [load]);

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !orgId || !user) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    const result = await uploadDocument({
      orgId,
      userId: user.id,
      file,
      kind: canManual ? uploadKind : 'reference',
    });
    setBusy(false);
    await load();
    if (result.error) setError(result.error);
    else if (result.warning)
      setInfo(`Arquivo anexado, mas a leitura do texto não funcionou: ${result.warning}`);
    else if (result.doc?.extraction_status === 'done') askAi(result.doc);
    else if (result.doc?.extraction_status === 'unsupported')
      setInfo('Arquivo anexado. Imagens ficam guardadas, mas a IA ainda não lê o conteúdo delas.');
    else if (result.doc?.extraction_status === 'error')
      setInfo(`Arquivo anexado, mas não foi possível lê-lo: ${result.doc.extraction_error ?? ''}`);
    else setInfo('Arquivo anexado, mas a leitura ainda não foi feita. Use "Ler de novo".');
  };

  /** Abre a conversa e pede à IA que diga o que entendeu do documento recém-lido. */
  const askAi = (doc: DocumentRecord) => {
    navigate('/chat', { state: { seed: documentSeed(doc.name, doc.kind) } });
  };

  const retry = async (doc: DocumentRecord) => {
    setBusy(true);
    setError(null);
    setInfo(null);
    const warning = await extractDocument(doc.id);
    setBusy(false);
    await load();
    if (warning) {
      setError(warning);
      return;
    }
    const fresh = await fetchDocument(doc.id);
    if (fresh?.extraction_status === 'done') askAi(fresh);
    else if (fresh?.extraction_error) setError(fresh.extraction_error);
    else setError('A leitura não terminou. Tente de novo em instantes.');
  };

  const toggleAi = async (doc: DocumentRecord) => {
    if (!supabase) return;
    const { data, error: err } = await supabase
      .from('documents')
      .update({ use_in_ai: !doc.use_in_ai })
      .eq('id', doc.id)
      .select('id');
    if (err) setError(friendlyError(err));
    else if (!data || data.length === 0)
      setError('Você não tem permissão para alterar este documento.');
    await load();
  };

  const remove = async (doc: DocumentRecord) => {
    if (!window.confirm(`Excluir "${doc.name}"? O arquivo será apagado.`)) return;
    const err = await removeDocument(doc);
    if (err) setError(err);
    await load();
  };

  return (
    <div className="surface-card team-card">
      <span className="eyebrow">{eyebrow}</span>
      <h3>{title}</h3>
      <p className="muted-line">{description}</p>
      {canUpload ? (
        <>
          <input
            ref={input}
            type="file"
            accept={DOCUMENT_ACCEPT}
            hidden
            onChange={(event) => void onFile(event)}
          />
          {canManual && (
            <>
              <label className="field-label" htmlFor="doc-kind">
                Tipo do documento
              </label>
              <select
                id="doc-kind"
                className="field-input"
                value={uploadKind}
                onChange={(e) => setUploadKind(e.target.value as DocumentKind)}
              >
                <option value="reference">
                  Projeto, plano ou documento de apoio (ex.: 5W2H em andamento)
                </option>
                <option value="brand_manual">Manual da marca</option>
              </select>
            </>
          )}
          <button
            type="button"
            className="button button-primary"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            {busy ? 'Enviando…' : 'Anexar arquivo'}
          </button>
          <small className="muted-line"> PDF, .txt, .md, PNG, JPG ou WebP · até 10 MB</small>
        </>
      ) : (
        <p className="muted-line">Só dono(a) e administradores anexam este tipo de arquivo.</p>
      )}
      {error && <FormMessage tone="error">{error}</FormMessage>}
      {info && <FormMessage tone="info">{info}</FormMessage>}
      {docs === null && !error && <p className="muted-line">Carregando…</p>}
      {docs !== null && docs.length === 0 && (
        <EmptyState
          icon={FileText}
          eyebrow="Nenhum arquivo"
          title={emptyTitle}
          description={emptyDescription}
        />
      )}
      <ul className="item-list">
        {docs?.map((doc) => (
          <li className="item-row" key={doc.id}>
            <div className="item-head">
              <strong>{doc.name}</strong>
              {statusPill(doc)}
            </div>
            <small className="muted-line">
              {kindLabels[doc.kind]} · {formatBytes(doc.size_bytes)} ·{' '}
              {new Date(doc.created_at).toLocaleDateString('pt-BR')}
              {doc.extraction_status === 'done' && !doc.use_in_ai ? ' · fora da IA' : ''}
            </small>
            {doc.extraction_error && doc.extraction_status !== 'done' && (
              <p className="item-body">{doc.extraction_error}</p>
            )}
            <div className="item-actions">
              <button
                type="button"
                className="link-button"
                onClick={() => void openDocument(doc).then((err) => err && setError(err))}
              >
                Baixar
              </button>
              {(doc.extraction_status === 'pending' || doc.extraction_status === 'error') &&
                canChange(doc) && (
                  <button
                    type="button"
                    className="link-button"
                    disabled={busy}
                    onClick={() => void retry(doc)}
                  >
                    Ler de novo
                  </button>
                )}
              {doc.extraction_status === 'done' && canUpload && (
                <button type="button" className="link-button" onClick={() => askAi(doc)}>
                  Perguntar à IA sobre este arquivo
                </button>
              )}
              {doc.extraction_status === 'done' && canChange(doc) && (
                <button type="button" className="link-button" onClick={() => void toggleAi(doc)}>
                  {doc.use_in_ai ? 'Não usar na IA' : 'Usar na IA'}
                </button>
              )}
              {canChange(doc) && (
                <button
                  type="button"
                  className="link-button danger"
                  onClick={() => void remove(doc)}
                >
                  Excluir
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
