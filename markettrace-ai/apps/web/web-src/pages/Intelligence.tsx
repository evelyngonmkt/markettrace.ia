import { useCallback, useEffect, useState, type FormEvent } from 'react';

import { useAuth } from '../auth/AuthContext';
import { DiagnosticsCard } from '../components/DiagnosticsCard';
import { Markdown } from '../components/Markdown';
import { BrainCircuit } from '../components/icons';
import { EmptyState, FormMessage, PageIntro, StatusPill } from '../components/ui';
import { functionError } from '../lib/functions';
import { friendlyError } from '../lib/messages';
import { supabase } from '../lib/supabase';
import { canContribute, frameworkOptions, type Brief } from '../lib/types';
import { useOrg } from '../org/OrgContext';

const STARTERS: { label: string; framework: string; question: string }[] = [
  {
    label: 'Ideias de conteúdo da semana',
    framework: '',
    question:
      'Me dê 10 ideias de conteúdo para esta semana (formatos, ganchos e chamadas), alinhadas ao tom de voz e aos objetivos da empresa.',
  },
  {
    label: 'Plano 5W2H do mês',
    framework: '5w2h',
    question:
      'Monte um plano de ação 5W2H para o próximo mês, considerando os projetos que já estão em andamento nos documentos.',
  },
  {
    label: 'Diagnóstico de posicionamento',
    framework: 'posicionamento',
    question:
      'Avalie o posicionamento atual da marca e proponha como ocupar um espaço mais claro frente aos concorrentes.',
  },
  {
    label: 'Melhorar a experiência do cliente',
    framework: 'cx',
    question:
      'Mapeie a jornada do cliente, aponte os maiores atritos e proponha melhorias priorizadas.',
  },
];

const COLUMNS = 'id, question, context, status, result_markdown, error_message, model, created_at';

export function Intelligence() {
  const { current } = useOrg();
  const { user } = useAuth();
  const orgId = current?.organization.id;
  const [briefs, setBriefs] = useState<Brief[] | null>(null);
  const [selected, setSelected] = useState<Brief | null>(null);
  const [question, setQuestion] = useState('');
  const [context, setContext] = useState('');
  const [framework, setFramework] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportTitle, setReportTitle] = useState('');
  const [reportMsg, setReportMsg] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!supabase || !orgId) return;
    const { data, error: err } = await supabase
      .from('briefs')
      .select(COLUMNS)
      .eq('organization_id', orgId)
      .order('created_at', { ascending: false })
      .limit(50);
    if (err) setError(friendlyError(err));
    else setBriefs((data ?? []) as Brief[]);
  }, [orgId]);

  useEffect(() => {
    setBriefs(null);
    setSelected(null);
    void load();
  }, [load]);

  const run = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase || !orgId) return;
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.functions.invoke('run-brief', {
      body: {
        organization_id: orgId,
        question,
        context: context || undefined,
        framework: framework || undefined,
      },
    });
    if (err) setError(await functionError(err));
    else {
      setQuestion('');
      setContext('');
    }
    await load();
    if (!err && data && typeof (data as { brief_id?: string }).brief_id === 'string') {
      const id = (data as { brief_id: string }).brief_id;
      const { data: fresh } = await supabase
        .from('briefs')
        .select(COLUMNS)
        .eq('id', id)
        .maybeSingle();
      if (fresh) setSelected(fresh as Brief);
    }
    setBusy(false);
  };

  const saveReport = async () => {
    if (!supabase || !orgId || !user || !selected?.result_markdown) return;
    setReportMsg(null);
    const title = (reportTitle.trim() || selected.question).slice(0, 200);
    const { error: err } = await supabase.from('reports').insert({
      organization_id: orgId,
      brief_id: selected.id,
      title,
      content_markdown: selected.result_markdown,
      created_by: user.id,
    });
    if (err) setReportMsg({ tone: 'error', text: friendlyError(err) });
    else setReportMsg({ tone: 'info', text: 'Relatório salvo. Veja em Relatórios.' });
  };

  const contribute = canContribute(current?.role);

  return (
    <div className="page-stack">
      <PageIntro
        eyebrow="Inteligência"
        title="Do brief à recomendação."
        description="Pergunte à MarketTrace AI. Ela usa o perfil da empresa, a memória aprovada, as fontes e os documentos (como o manual da marca), aplica métodos como PDCA e 5W2H e não inventa dados de mercado."
        action={
          <StatusPill tone="violet">
            {briefs?.length ?? 0} {briefs?.length === 1 ? 'análise' : 'análises'}
          </StatusPill>
        }
      />
      <section className="company-grid">
        <div className="surface-card company-card-main">
          <span className="eyebrow">Novo brief</span>
          {!contribute ? (
            <p className="muted-line">Seu papel é somente leitura nesta empresa.</p>
          ) : (
            <form onSubmit={(event) => void run(event)}>
              <span className="field-label">Comece por um atalho</span>
              <div className="chip-row">
                {STARTERS.map((starter) => (
                  <button
                    key={starter.label}
                    type="button"
                    className="chip"
                    onClick={() => {
                      setFramework(starter.framework);
                      setQuestion(starter.question);
                    }}
                  >
                    {starter.label}
                  </button>
                ))}
              </div>
              <label className="field-label" htmlFor="brief-framework">
                Método (opcional)
              </label>
              <select
                id="brief-framework"
                className="field-input"
                value={framework}
                onChange={(e) => setFramework(e.target.value)}
              >
                {frameworkOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
              <small className="muted-line">
                {frameworkOptions.find((option) => option.id === framework)?.hint}
              </small>
              <label className="field-label" htmlFor="brief-question">
                Qual decisão ou desafio de marketing você quer analisar?
              </label>
              <textarea
                id="brief-question"
                className="field-input field-textarea"
                required
                minLength={5}
                maxLength={4000}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ex.: Como estruturar o lançamento da coleção de verão no Instagram com R$ 3 mil de verba?"
              />
              <label className="field-label" htmlFor="brief-context">
                Contexto adicional (opcional)
              </label>
              <textarea
                id="brief-context"
                className="field-input"
                rows={4}
                maxLength={8000}
                value={context}
                onChange={(e) => setContext(e.target.value)}
                placeholder="Dados, restrições, prazos ou resultados anteriores relevantes para esta pergunta."
              />
              {error && <FormMessage tone="error">{error}</FormMessage>}
              <button className="button button-primary form-submit" disabled={busy}>
                {busy ? 'Analisando… pode levar até 1 minuto' : 'Gerar análise'}
              </button>
            </form>
          )}
          <div className="diag-box">
            <span className="muted-line">A análise não responde? Teste o sistema:</span>
            <DiagnosticsCard compact />
          </div>
        </div>
        <div className="surface-card team-card">
          <span className="eyebrow">Histórico</span>
          <h3>Análises da empresa</h3>
          {briefs === null && !error && <p className="muted-line">Carregando…</p>}
          {briefs !== null && briefs.length === 0 && (
            <EmptyState
              icon={BrainCircuit}
              eyebrow="Nenhuma análise"
              title="Faça o primeiro brief"
              description="O resultado aparece aqui e pode virar um relatório."
            />
          )}
          <ul className="item-list">
            {briefs?.map((brief) => (
              <li className="item-row" key={brief.id}>
                <button
                  type="button"
                  className="item-select"
                  onClick={() => {
                    setSelected(brief);
                    setReportMsg(null);
                    setReportTitle('');
                  }}
                >
                  <strong>{brief.question.slice(0, 110)}</strong>
                  <small className="muted-line">
                    {new Date(brief.created_at).toLocaleString('pt-BR')} ·{' '}
                    {brief.status === 'done'
                      ? 'concluída'
                      : brief.status === 'running'
                        ? 'em andamento'
                        : 'com erro'}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </section>
      {selected && (
        <section className="surface-card result-card">
          <span className="eyebrow">Resultado</span>
          <h3>{selected.question}</h3>
          {selected.status === 'done' && selected.result_markdown ? (
            <>
              <Markdown text={selected.result_markdown} />
              <p className="muted-line">
                Gerado por {selected.model ?? 'modelo configurado'}. Confira os dados antes de
                decidir: a IA não consulta a internet.
              </p>
              {contribute && (
                <div className="report-save">
                  <input
                    className="field-input"
                    value={reportTitle}
                    maxLength={200}
                    onChange={(e) => setReportTitle(e.target.value)}
                    placeholder="Título do relatório (opcional)"
                    aria-label="Título do relatório"
                  />
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => void saveReport()}
                  >
                    Salvar como relatório
                  </button>
                </div>
              )}
              {reportMsg && <FormMessage tone={reportMsg.tone}>{reportMsg.text}</FormMessage>}
            </>
          ) : (
            <FormMessage tone={selected.status === 'error' ? 'error' : 'info'}>
              {selected.status === 'error'
                ? (selected.error_message ?? 'A análise falhou.')
                : 'Análise em andamento…'}
            </FormMessage>
          )}
        </section>
      )}
    </div>
  );
}
