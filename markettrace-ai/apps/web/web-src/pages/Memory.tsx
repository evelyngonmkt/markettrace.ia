import { useCallback, useEffect, useState, type FormEvent } from 'react';

import { useAuth } from '../auth/AuthContext';
import { DocumentsPanel } from '../components/DocumentsPanel';
import { Database } from '../components/icons';
import { EmptyState, FormMessage, PageIntro, StatusPill } from '../components/ui';
import { friendlyError } from '../lib/messages';
import { supabase } from '../lib/supabase';
import {
  canApproveMemory,
  canContribute,
  memoryStatusLabels,
  type MemoryItem,
  type MemoryStatus,
} from '../lib/types';
import { useOrg } from '../org/OrgContext';

const COLUMNS = 'id, title, content, category, status, version, created_by, updated_at';

export function Memory() {
  const { current } = useOrg();
  const { user } = useAuth();
  const orgId = current?.organization.id;
  const role = current?.role;
  const [items, setItems] = useState<MemoryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<MemoryItem | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!supabase || !orgId) return;
    const { data, error: err } = await supabase
      .from('memory_items')
      .select(COLUMNS)
      .eq('organization_id', orgId)
      .order('updated_at', { ascending: false });
    if (err) setError(friendlyError(err));
    else {
      setError(null);
      setItems((data ?? []) as MemoryItem[]);
    }
  }, [orgId]);

  useEffect(() => {
    setItems(null);
    void load();
  }, [load]);

  const reset = () => {
    setEditing(null);
    setTitle('');
    setContent('');
    setCategory('');
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase || !orgId || !user) return;
    setBusy(true);
    setError(null);
    const fields = {
      title: title.trim(),
      content: content.trim(),
      category: category.trim() || null,
    };
    const result = editing
      ? await supabase.from('memory_items').update(fields).eq('id', editing.id).select('id')
      : await supabase
          .from('memory_items')
          .insert({
            ...fields,
            organization_id: orgId,
            created_by: user.id,
            status: canApproveMemory(role) ? 'approved' : 'pending',
          })
          .select('id');
    setBusy(false);
    if (result.error) setError(friendlyError(result.error));
    else if (!result.data || result.data.length === 0)
      setError('Você não tem permissão para alterar este item.');
    else {
      reset();
      await load();
    }
  };

  const setStatus = async (item: MemoryItem, status: MemoryStatus) => {
    if (!supabase) return;
    const { data, error: err } = await supabase
      .from('memory_items')
      .update({ status })
      .eq('id', item.id)
      .select('id');
    if (err) setError(friendlyError(err));
    else if (!data || data.length === 0) setError('Você não tem permissão para alterar este item.');
    else await load();
  };

  const remove = async (item: MemoryItem) => {
    if (!supabase || !window.confirm(`Excluir "${item.title}" definitivamente?`)) return;
    const { error: err } = await supabase.from('memory_items').delete().eq('id', item.id);
    if (err) setError(friendlyError(err));
    else await load();
  };

  const contribute = canContribute(role);
  const approver = canApproveMemory(role);
  const canEditItem = (item: MemoryItem) =>
    approver || (item.created_by === user?.id && item.status === 'pending' && contribute);

  return (
    <div className="page-stack">
      <PageIntro
        eyebrow="Conhecimento · 04"
        title="A memória que a sua empresa controla."
        description="Fatos, decisões e diretrizes da empresa. Só o que estiver aprovado entra no contexto das análises de IA."
        action={
          <StatusPill tone="green">
            {items?.filter((i) => i.status === 'approved').length ?? 0} aprovadas
          </StatusPill>
        }
      />
      <section className="company-grid">
        <div className="surface-card company-card-main">
          <span className="eyebrow">{editing ? 'Editar item' : 'Novo item de memória'}</span>
          {!contribute ? (
            <p className="muted-line">Seu papel é somente leitura nesta empresa.</p>
          ) : (
            <form onSubmit={(event) => void submit(event)}>
              <label className="field-label" htmlFor="mem-title">
                Título
              </label>
              <input
                id="mem-title"
                className="field-input"
                required
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Tom de voz da marca"
              />
              <label className="field-label" htmlFor="mem-cat">
                Categoria (opcional)
              </label>
              <input
                id="mem-cat"
                className="field-input"
                maxLength={60}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Ex.: marca, público, produto, política"
              />
              <label className="field-label" htmlFor="mem-content">
                Conteúdo
              </label>
              <textarea
                id="mem-content"
                className="field-input field-textarea"
                required
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Escreva com o nível de detalhe que a IA deve considerar."
              />
              {error && <FormMessage tone="error">{error}</FormMessage>}
              {!approver && !editing && (
                <p className="muted-line">
                  Sua contribuição ficará aguardando aprovação de um(a) administrador(a).
                </p>
              )}
              <button className="button button-primary form-submit" disabled={busy}>
                {busy
                  ? 'Salvando…'
                  : editing
                    ? 'Salvar alterações'
                    : approver
                      ? 'Adicionar e aprovar'
                      : 'Enviar para aprovação'}
              </button>
              {editing && (
                <button type="button" className="link-button" onClick={reset}>
                  Cancelar edição
                </button>
              )}
            </form>
          )}
        </div>
        <div className="surface-card team-card">
          <span className="eyebrow">Itens</span>
          <h3>Memória da empresa</h3>
          {error && contribute === false && <FormMessage tone="error">{error}</FormMessage>}
          {items === null && !error && <p className="muted-line">Carregando…</p>}
          {items !== null && items.length === 0 && (
            <EmptyState
              icon={Database}
              eyebrow="Nada por aqui"
              title="Nenhum item ainda"
              description="Cadastre o primeiro fato ou diretriz da empresa."
            />
          )}
          <ul className="item-list">
            {items?.map((item) => (
              <li className="item-row" key={item.id}>
                <div className="item-head">
                  <strong>{item.title}</strong>
                  <StatusPill
                    tone={
                      item.status === 'approved'
                        ? 'green'
                        : item.status === 'pending'
                          ? 'violet'
                          : 'neutral'
                    }
                  >
                    {memoryStatusLabels[item.status]}
                  </StatusPill>
                </div>
                {item.category && (
                  <small className="muted-line">
                    {item.category} · v{item.version}
                  </small>
                )}
                <p className="item-body">{item.content}</p>
                <div className="item-actions">
                  {canEditItem(item) && (
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => {
                        setEditing(item);
                        setTitle(item.title);
                        setContent(item.content);
                        setCategory(item.category ?? '');
                      }}
                    >
                      Editar
                    </button>
                  )}
                  {approver && item.status !== 'approved' && (
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => void setStatus(item, 'approved')}
                    >
                      Aprovar
                    </button>
                  )}
                  {approver && item.status === 'approved' && (
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => void setStatus(item, 'archived')}
                    >
                      Arquivar
                    </button>
                  )}
                  {approver && (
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
      <section>
        <DocumentsPanel
          eyebrow="Documentos"
          title="Documentos da empresa"
          description="Anexe o manual da marca, planos e projetos em andamento (como um 5W2H), briefings e apresentações. PDFs e textos são lidos e a IA passa a considerá-los. Imagens ficam anexadas, mas a IA ainda não lê o conteúdo delas."
          emptyTitle="Anexe o primeiro documento"
          emptyDescription="Qualquer pessoa que edita pode anexar; o manual da marca é só para dono(a) e administradores."
        />
      </section>
    </div>
  );
}
