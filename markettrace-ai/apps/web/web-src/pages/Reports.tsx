import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';

import { useAuth } from '../auth/AuthContext';
import { DocumentsPanel } from '../components/DocumentsPanel';
import { Markdown } from '../components/Markdown';
import { FileText } from '../components/icons';
import { EmptyState, FormMessage, PageIntro } from '../components/ui';
import { fetchExtractedText, uploadDocument } from '../lib/documents';
import { TEXT_DOCUMENT_ACCEPT } from '../lib/files';
import { friendlyError } from '../lib/messages';
import { supabase } from '../lib/supabase';
import { canApproveMemory, canContribute, type Report } from '../lib/types';
import { useOrg } from '../org/OrgContext';

const COLUMNS = 'id, brief_id, title, content_markdown, created_by, created_at, updated_at';

function download(report: Report) {
  const blob = new Blob([`# ${report.title}\n\n${report.content_markdown}\n`], {
    type: 'text/markdown;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${report.title.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 60) || 'relatorio'}.md`;
  link.click();
  URL.revokeObjectURL(url);
}

export function Reports() {
  const { current } = useOrg();
  const { user } = useAuth();
  const orgId = current?.organization.id;
  const [reports, setReports] = useState<Report[] | null>(null);
  const [selected, setSelected] = useState<Report | null>(null);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  const importInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!supabase || !orgId) return;
    const { data, error: err } = await supabase
      .from('reports')
      .select(COLUMNS)
      .eq('organization_id', orgId)
      .order('created_at', { ascending: false });
    if (err) setError(friendlyError(err));
    else setReports((data ?? []) as Report[]);
  }, [orgId]);

  useEffect(() => {
    setReports(null);
    setSelected(null);
    void load();
  }, [load]);

  const canChange = (r: Report) =>
    canApproveMemory(current?.role) || (r.created_by === user?.id && canContribute(current?.role));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase || !selected) return;
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('reports')
      .update({ title: title.trim(), content_markdown: content })
      .eq('id', selected.id)
      .select(COLUMNS);
    setBusy(false);
    if (err) setError(friendlyError(err));
    else if (!data || data.length === 0)
      setError('Você não tem permissão para editar este relatório.');
    else {
      setEditing(false);
      setSelected(data[0] as Report);
      await load();
    }
  };

  const startCreate = () => {
    setSelected(null);
    setEditing(false);
    setCreating(true);
    setTitle('');
    setContent('');
    setImportMsg(null);
    setError(null);
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase || !orgId || !user) return;
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('reports')
      .insert({
        organization_id: orgId,
        title: title.trim(),
        content_markdown: content,
        created_by: user.id,
      })
      .select(COLUMNS)
      .single();
    setBusy(false);
    if (err || !data) setError(friendlyError(err));
    else {
      setCreating(false);
      setSelected(data as Report);
      await load();
    }
  };

  /** Importa um PDF/.txt/.md: o texto lido entra no campo de conteúdo para você revisar antes de salvar. */
  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !orgId || !user) return;
    setImporting(true);
    setImportMsg(null);
    const result = await uploadDocument({
      orgId,
      userId: user.id,
      file,
      kind: 'report_source',
      useInAi: false,
      textOnly: true,
    });
    if (result.error || !result.doc) {
      setImporting(false);
      setImportMsg({ tone: 'error', text: result.error ?? 'Não foi possível importar.' });
      return;
    }
    if (result.doc.extraction_status !== 'done') {
      setImporting(false);
      setImportMsg({
        tone: 'error',
        text:
          result.doc.extraction_error ??
          result.warning ??
          'O arquivo foi guardado, mas não foi possível ler o texto dele.',
      });
      return;
    }
    const text = await fetchExtractedText(result.doc.id);
    setImporting(false);
    if (!text) {
      setImportMsg({ tone: 'error', text: 'Não foi possível recuperar o texto lido.' });
      return;
    }
    setContent((previous) => (previous.trim() ? `${previous.trimEnd()}\n\n${text}` : text));
    setTitle((previous) => previous || file.name.replace(/\.[^.]+$/, '').slice(0, 200));
    setImportMsg({ tone: 'info', text: 'Texto importado. Revise e salve.' });
  };

  const remove = async (report: Report) => {
    if (!supabase || !window.confirm(`Excluir o relatório "${report.title}"?`)) return;
    const { error: err } = await supabase.from('reports').delete().eq('id', report.id);
    if (err) setError(friendlyError(err));
    else {
      setSelected(null);
      await load();
    }
  };

  return (
    <div className="page-stack">
      <PageIntro
        eyebrow="Entrega · 05"
        title="Relatórios prontos para decidir."
        description="Escreva ou importe um relatório (PDF, texto), ou salve uma análise da Inteligência. Edite, baixe em Markdown ou imprima como PDF."
        action={
          canContribute(current?.role) ? (
            <button type="button" className="button button-primary" onClick={startCreate}>
              Novo relatório
            </button>
          ) : undefined
        }
      />
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <section className="company-grid">
        <div className="surface-card team-card">
          <span className="eyebrow">Biblioteca</span>
          <h3>Relatórios da empresa</h3>
          {reports === null && !error && <p className="muted-line">Carregando…</p>}
          {reports !== null && reports.length === 0 && (
            <EmptyState
              icon={FileText}
              eyebrow="Nenhum relatório"
              title="Salve uma análise"
              description="Clique em “Novo relatório” ou, em Inteligência, gere uma análise e salve como relatório."
            />
          )}
          <ul className="item-list">
            {reports?.map((report) => (
              <li className="item-row" key={report.id}>
                <button
                  type="button"
                  className="item-select"
                  onClick={() => {
                    setSelected(report);
                    setEditing(false);
                    setCreating(false);
                  }}
                >
                  <strong>{report.title}</strong>
                  <small className="muted-line">
                    {new Date(report.created_at).toLocaleDateString('pt-BR')}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="surface-card company-card-main result-card">
          {!selected && !creating && (
            <p className="muted-line">Selecione um relatório na lista ou crie um novo.</p>
          )}
          {creating && (
            <form onSubmit={(event) => void create(event)}>
              <span className="eyebrow">Novo relatório</span>
              <label className="field-label" htmlFor="new-rep-title">
                Título
              </label>
              <input
                id="new-rep-title"
                className="field-input"
                required
                minLength={2}
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <div className="logo-actions">
                <input
                  ref={importInput}
                  type="file"
                  accept={TEXT_DOCUMENT_ACCEPT}
                  hidden
                  onChange={(event) => void importFile(event)}
                />
                <button
                  type="button"
                  className="button button-quiet"
                  disabled={importing}
                  onClick={() => importInput.current?.click()}
                >
                  {importing ? 'Lendo arquivo…' : 'Importar PDF ou texto'}
                </button>
                <small className="muted-line">
                  PDF, .txt ou .md · o texto entra abaixo para revisão
                </small>
              </div>
              {importMsg && <FormMessage tone={importMsg.tone}>{importMsg.text}</FormMessage>}
              <label className="field-label" htmlFor="new-rep-content">
                Conteúdo (Markdown)
              </label>
              <textarea
                id="new-rep-content"
                className="field-input field-textarea"
                required
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Escreva ou cole o relatório aqui, ou importe um arquivo."
              />
              <button className="button button-primary form-submit" disabled={busy || importing}>
                {busy ? 'Salvando…' : 'Salvar relatório'}
              </button>
              <button type="button" className="link-button" onClick={() => setCreating(false)}>
                Cancelar
              </button>
            </form>
          )}
          {selected && !editing && (
            <>
              <span className="eyebrow">Relatório</span>
              <h3>{selected.title}</h3>
              <Markdown text={selected.content_markdown} />
              <div className="item-actions">
                <button type="button" className="link-button" onClick={() => download(selected)}>
                  Baixar .md
                </button>
                <button type="button" className="link-button" onClick={() => window.print()}>
                  Imprimir / PDF
                </button>
                {canChange(selected) && (
                  <>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => {
                        setEditing(true);
                        setTitle(selected.title);
                        setContent(selected.content_markdown);
                      }}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      className="link-button danger"
                      onClick={() => void remove(selected)}
                    >
                      Excluir
                    </button>
                  </>
                )}
              </div>
            </>
          )}
          {selected && editing && (
            <form onSubmit={(event) => void save(event)}>
              <label className="field-label" htmlFor="rep-title">
                Título
              </label>
              <input
                id="rep-title"
                className="field-input"
                required
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <label className="field-label" htmlFor="rep-content">
                Conteúdo (Markdown)
              </label>
              <textarea
                id="rep-content"
                className="field-input field-textarea"
                required
                value={content}
                onChange={(e) => setContent(e.target.value)}
              />
              <button className="button button-primary form-submit" disabled={busy}>
                {busy ? 'Salvando…' : 'Salvar'}
              </button>
              <button type="button" className="link-button" onClick={() => setEditing(false)}>
                Cancelar
              </button>
            </form>
          )}
        </div>
      </section>
      <section>
        <DocumentsPanel
          kind="reference"
          eyebrow="Biblioteca"
          title="Documentos de apoio"
          description="Anexe PDFs e textos (planos, briefings, apresentações). O texto lido é usado pela IA nas análises; você pode desligar um documento da IA quando quiser."
          emptyTitle="Nenhum documento anexado"
          emptyDescription="Anexe o primeiro arquivo para a IA considerar."
        />
      </section>
    </div>
  );
}
