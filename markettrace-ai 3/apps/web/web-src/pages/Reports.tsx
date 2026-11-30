import { useCallback, useEffect, useState, type FormEvent } from 'react';

import { useAuth } from '../auth/AuthContext';
import { Markdown } from '../components/Markdown';
import { FileText } from '../components/icons';
import { EmptyState, FormMessage, PageIntro } from '../components/ui';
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
        description="Análises salvas da Inteligência. Edite o texto, baixe em Markdown ou imprima como PDF."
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
              description="Em Inteligência, gere uma análise e clique em “Salvar como relatório”."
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
          {!selected && <p className="muted-line">Selecione um relatório na lista.</p>}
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
    </div>
  );
}
