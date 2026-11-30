import { useCallback, useEffect, useState, type FormEvent } from 'react';

import { useAuth } from '../auth/AuthContext';
import { Search } from '../components/icons';
import { EmptyState, FormMessage, PageIntro } from '../components/ui';
import { friendlyError } from '../lib/messages';
import { supabase } from '../lib/supabase';
import { canApproveMemory, canContribute, type ResearchSource } from '../lib/types';
import { useOrg } from '../org/OrgContext';

const COLUMNS = 'id, title, url, finding, created_by, created_at';

export function Research() {
  const { current } = useOrg();
  const { user } = useAuth();
  const orgId = current?.organization.id;
  const [items, setItems] = useState<ResearchSource[] | null>(null);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [finding, setFinding] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase || !orgId || !user) return;
    if (url.trim() && !/^https?:\/\//i.test(url.trim())) {
      setError('O link precisa começar com http:// ou https://.');
      return;
    }
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.from('research_sources').insert({
      organization_id: orgId,
      title: title.trim(),
      url: url.trim() || null,
      finding: finding.trim(),
      created_by: user.id,
    });
    setBusy(false);
    if (err) setError(friendlyError(err));
    else {
      setTitle('');
      setUrl('');
      setFinding('');
      await load();
    }
  };

  const remove = async (item: ResearchSource) => {
    if (!supabase || !window.confirm(`Excluir "${item.title}"?`)) return;
    const { error: err } = await supabase.from('research_sources').delete().eq('id', item.id);
    if (err) setError(friendlyError(err));
    else await load();
  };

  const contribute = canContribute(current?.role);

  return (
    <div className="page-stack">
      <PageIntro
        eyebrow="Sinais externos · 03"
        title="Pesquisa com fonte registrada."
        description="Registre achados de mercado com a fonte de origem. A coleta automática na internet ainda não existe: tudo aqui é inserido por pessoas, com rastreabilidade."
      />
      <section className="company-grid">
        <div className="surface-card company-card-main">
          <span className="eyebrow">Novo achado</span>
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
                placeholder="Ex.: Relatório do setor de moda 2026"
              />
              <label className="field-label" htmlFor="rs-url">
                Link da fonte (opcional)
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
              <label className="field-label" htmlFor="rs-finding">
                O que a fonte mostra
              </label>
              <textarea
                id="rs-finding"
                className="field-input field-textarea"
                required
                value={finding}
                onChange={(e) => setFinding(e.target.value)}
                placeholder="Resuma o achado com suas palavras e cite números só se estiverem na fonte."
              />
              {error && <FormMessage tone="error">{error}</FormMessage>}
              <button className="button button-primary form-submit" disabled={busy}>
                {busy ? 'Salvando…' : 'Registrar achado'}
              </button>
            </form>
          )}
        </div>
        <div className="surface-card team-card">
          <span className="eyebrow">Biblioteca de fontes</span>
          <h3>Achados registrados</h3>
          {items === null && !error && <p className="muted-line">Carregando…</p>}
          {items !== null && items.length === 0 && (
            <EmptyState
              icon={Search}
              eyebrow="Nada registrado"
              title="Biblioteca vazia"
              description="Registre o primeiro achado com a sua fonte."
            />
          )}
          <ul className="item-list">
            {items?.map((item) => (
              <li className="item-row" key={item.id}>
                <div className="item-head">
                  <strong>{item.title}</strong>
                </div>
                {item.url && /^https?:\/\//i.test(item.url) && (
                  <a
                    className="muted-line"
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {item.url}
                  </a>
                )}
                <p className="item-body">{item.finding}</p>
                {(canApproveMemory(current?.role) ||
                  (item.created_by === user?.id && contribute)) && (
                  <div className="item-actions">
                    <button
                      type="button"
                      className="link-button danger"
                      onClick={() => void remove(item)}
                    >
                      Excluir
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
