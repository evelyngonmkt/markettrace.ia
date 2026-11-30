import { useCallback, useEffect, useState, type FormEvent } from 'react';

import { useAuth } from '../auth/AuthContext';
import { DiagnosticsCard } from '../components/DiagnosticsCard';
import { Markdown } from '../components/Markdown';
import { Search } from '../components/icons';
import { EmptyState, FormMessage, PageIntro, StatusPill } from '../components/ui';
import { functionError } from '../lib/functions';
import { friendlyError } from '../lib/messages';
import { supabase } from '../lib/supabase';
import { canApproveMemory, canContribute, type ResearchSource } from '../lib/types';
import { useOrg } from '../org/OrgContext';

const COLUMNS =
  'id, title, url, finding, created_by, created_at, analysis_status, analysis_markdown, analysis_error, analysis_model, analyzed_at';
const isHttp = (value: string) => /^https?:\/\//i.test(value.trim());

export function Research() {
  const { current } = useOrg();
  const { user } = useAuth();
  const orgId = current?.organization.id;
  const [items, setItems] = useState<ResearchSource[] | null>(null);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [finding, setFinding] = useState('');
  const [autoAnalyze, setAutoAnalyze] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [analyzing, setAnalyzing] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabase || !orgId) return;
    const { data, error: err } = await supabase
      .from('research_sources')
      .select(COLUMNS)
      .eq('organization_id', orgId)
      .order('created_at', { ascending: false });
    if (err) setError(friendlyError(err));
    else setItems((data ?? []) as ResearchSource[]);
  }, [orgId]);

  useEffect(() => {
    setItems(null);
    void load();
  }, [load]);

  const analyze = async (id: string) => {
    if (!supabase) return;
    setAnalyzing(id);
    setError(null);
    setNotice(null);
    const { error: err } = await supabase.functions.invoke('analyze-source', {
      body: { source_id: id },
    });
    if (err) setError(await functionError(err));
    await load();
    if (!err) {
      // confere o que ficou salvo: só diz "concluída" se a análise realmente existe
      const { data } = await supabase
        .from('research_sources')
        .select('analysis_status, analysis_markdown, analysis_error')
        .eq('id', id)
        .maybeSingle();
      const saved = data as {
        analysis_status: string | null;
        analysis_markdown: string | null;
        analysis_error: string | null;
      } | null;
      if (saved?.analysis_status === 'done' && saved.analysis_markdown) {
        setOpenId(id);
        setNotice('Análise concluída. O resultado está aberto no cartão da fonte, ao lado.');
      } else if (saved?.analysis_error) setError(saved.analysis_error);
      else
        setError(
          'A análise terminou, mas o resultado não foi salvo. Abra Conta → Verificar sistema para ver o motivo.',
        );
    }
    setAnalyzing(null);
  };

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase || !orgId || !user) return;
    setError(null);
    setNotice(null);
    const link = url.trim();
    const text = finding.trim();
    if (link && !isHttp(link)) {
      setError('O link precisa começar com http:// ou https://.');
      return;
    }
    if (!link && !text) {
      setError('Informe o link da fonte ou escreva o achado.');
      return;
    }
    setBusy(true);
    const { data, error: err } = await supabase
      .from('research_sources')
      .insert({
        organization_id: orgId,
        title: title.trim(),
        url: link || null,
        finding: text || null,
        created_by: user.id,
      })
      .select('id')
      .single();
    setBusy(false);
    if (err || !data) {
      setError(friendlyError(err));
      return;
    }
    setTitle('');
    setUrl('');
    setFinding('');
    await load();
    if (link && autoAnalyze) await analyze((data as { id: string }).id);
  };

  const remove = async (item: ResearchSource) => {
    if (!supabase || !window.confirm(`Excluir "${item.title}"?`)) return;
    const { error: err } = await supabase.from('research_sources').delete().eq('id', item.id);
    if (err) setError(friendlyError(err));
    else await load();
  };

  const contribute = canContribute(current?.role);
  const canChange = (item: ResearchSource) =>
    canApproveMemory(current?.role) || (item.created_by === user?.id && contribute);

  return (
    <div className="page-stack">
      <PageIntro
        eyebrow="Sinais externos · 03"
        title="Pesquisa com fonte registrada."
        description="Cole o link de uma fonte e a MarketTrace AI lê a página e analisa o que ela diz, com base apenas no texto da página. A IA não pesquisa sozinha na internet."
      />
      <section className="company-grid">
        <div className="surface-card company-card-main">
          <span className="eyebrow">Nova fonte</span>
          {!contribute ? (
            <p className="muted-line">Seu papel é somente leitura nesta empresa.</p>
          ) : (
            <form onSubmit={(event) => void add(event)}>
              <label className="field-label" htmlFor="rs-title">
                Título
              </label>
              <input
                id="rs-title"
                className="field-input"
                required
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Site do concorrente X"
              />
              <label className="field-label" htmlFor="rs-url">
                Link da fonte
              </label>
              <input
                id="rs-url"
                className="field-input"
                type="url"
                maxLength={2000}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://…"
              />
              {url.trim() && (
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={autoAnalyze}
                    onChange={(e) => setAutoAnalyze(e.target.checked)}
                  />
                  Analisar esta fonte com IA ao registrar
                </label>
              )}
              <label className="field-label" htmlFor="rs-finding">
                Sua anotação (opcional se houver link)
              </label>
              <textarea
                id="rs-finding"
                className="field-input field-textarea"
                value={finding}
                onChange={(e) => setFinding(e.target.value)}
                placeholder="O que você já sabe sobre esta fonte. Cite números só se estiverem nela."
              />
              {error && (
                <>
                  <FormMessage tone="error">{error}</FormMessage>
                  <DiagnosticsCard compact />
                </>
              )}
              {notice && <FormMessage tone="info">{notice}</FormMessage>}
              <button
                className="button button-primary form-submit"
                disabled={busy || analyzing !== null}
              >
                {busy ? 'Salvando…' : analyzing ? 'Analisando… até 1 minuto' : 'Registrar fonte'}
              </button>
            </form>
          )}
        </div>
        <div className="surface-card team-card">
          <span className="eyebrow">Biblioteca de fontes</span>
          <h3>Fontes registradas</h3>
          {!contribute && error && <FormMessage tone="error">{error}</FormMessage>}
          {items === null && !error && <p className="muted-line">Carregando…</p>}
          {items !== null && items.length === 0 && (
            <EmptyState
              icon={Search}
              eyebrow="Nada registrado"
              title="Biblioteca vazia"
              description="Registre a primeira fonte com o link dela."
            />
          )}
          <ul className="item-list">
            {items?.map((item) => (
              <li className="item-row" key={item.id}>
                <div className="item-head">
                  <strong>{item.title}</strong>
                  {item.analysis_status === 'done' && (
                    <StatusPill tone="green">Analisada</StatusPill>
                  )}
                  {item.analysis_status === 'running' && (
                    <StatusPill tone="violet">Analisando</StatusPill>
                  )}
                  {item.analysis_status === 'error' && <StatusPill>Falha na análise</StatusPill>}
                </div>
                {item.url && isHttp(item.url) && (
                  <a
                    className="muted-line"
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {item.url}
                  </a>
                )}
                {item.finding && <p className="item-body">{item.finding}</p>}
                {item.analysis_status === 'error' && item.analysis_error && (
                  <FormMessage tone="error">{item.analysis_error}</FormMessage>
                )}
                {item.analysis_status === 'done' && item.analysis_markdown && (
                  <details className="analysis-box" open={openId === item.id}>
                    <summary>
                      Ver análise da IA
                      {item.analyzed_at
                        ? ` · ${new Date(item.analyzed_at).toLocaleDateString('pt-BR')}`
                        : ''}
                    </summary>
                    <Markdown text={item.analysis_markdown} />
                    <p className="muted-line">
                      Gerada por {item.analysis_model ?? 'modelo configurado'} a partir do texto da
                      página. Confira a fonte antes de decidir.
                    </p>
                  </details>
                )}
                <div className="item-actions">
                  {item.url && contribute && (
                    <button
                      type="button"
                      className="link-button"
                      disabled={analyzing !== null}
                      onClick={() => void analyze(item.id)}
                    >
                      {analyzing === item.id
                        ? 'Analisando…'
                        : item.analysis_status === 'done'
                          ? 'Analisar de novo'
                          : 'Analisar com IA'}
                    </button>
                  )}
                  {canChange(item) && (
                    <button
                      type="button"
                      className="link-button danger"
                      onClick={() => void remove(item)}
                    >
                      Excluir
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
