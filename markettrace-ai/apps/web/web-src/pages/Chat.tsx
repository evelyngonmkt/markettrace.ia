import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { useAuth } from '../auth/AuthContext';
import { DiagnosticsCard } from '../components/DiagnosticsCard';
import { Markdown } from '../components/Markdown';
import { FormMessage, PageIntro, StatusPill } from '../components/ui';
import {
  chatStorageKey,
  clearChat,
  loadChat,
  saveChat,
  sendChat,
  type ChatMessage,
} from '../lib/chat';
import { supabase } from '../lib/supabase';
import { canContribute, frameworkOptions } from '../lib/types';
import { useOrg } from '../org/OrgContext';

const STARTERS = [
  'O que você já sabe sobre a minha empresa?',
  'Me dê 10 ideias de conteúdo para esta semana.',
  'Quais estratégias devemos usar para a próxima campanha sazonal?',
  'Monte um plano 5W2H para o próximo mês.',
];

const uid = () => crypto.randomUUID();

export function Chat() {
  const { current } = useOrg();
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const orgId = current?.organization.id;
  const key = orgId && user ? chatStorageKey(orgId, user.id) : null;
  const contribute = canContribute(current?.role);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [readyKey, setReadyKey] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [framework, setFramework] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [docNames, setDocNames] = useState<string[] | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const seeded = useRef<string | null>(null);

  // carrega a conversa guardada neste navegador
  useEffect(() => {
    if (!key) return;
    setMessages(loadChat(key));
    setError(null);
    setReadyKey(key);
  }, [key]);

  useEffect(() => {
    if (key && readyKey === key) saveChat(key, messages);
    // resposta longa da IA: mostra o começo dela; mensagem do usuário ou "pensando": vai para o fim
    const box = log.current;
    if (!box) return;
    const last = messages[messages.length - 1];
    const el =
      last?.role === 'assistant' ? box.querySelector<HTMLElement>(`[data-msg="${last.id}"]`) : null;
    box.scrollTop = el ? Math.max(el.offsetTop - 8, 0) : box.scrollHeight;
  }, [messages, busy, key, readyKey]);

  // quais documentos a IA consegue ler agora (transparência)
  const loadDocs = useCallback(async () => {
    if (!supabase || !orgId) return;
    const { data } = await supabase
      .from('documents')
      .select('name')
      .eq('organization_id', orgId)
      .eq('use_in_ai', true)
      .eq('extraction_status', 'done');
    setDocNames(((data ?? []) as { name: string }[]).map((d) => d.name));
  }, [orgId]);
  useEffect(() => {
    setDocNames(null);
    void loadDocs();
  }, [loadDocs]);

  const ask = useCallback(
    async (content: string, base: ChatMessage[]) => {
      if (!orgId) return;
      const next: ChatMessage[] = [...base, { id: uid(), role: 'user', content, at: Date.now() }];
      setMessages(next);
      setBusy(true);
      setError(null);
      const result = await sendChat(orgId, next, framework);
      setBusy(false);
      if (result.error || !result.reply) {
        setError(result.error ?? 'A IA não respondeu.');
        return;
      }
      setMessages([
        ...next,
        { id: uid(), role: 'assistant', content: result.reply, at: Date.now() },
      ]);
    },
    [orgId, framework],
  );

  // mensagem automática vinda dos documentos ("o que você entendeu?")
  const seed = (location.state as { seed?: string } | null)?.seed;
  useEffect(() => {
    if (!seed || !key || readyKey !== key || seeded.current === seed) return;
    seeded.current = seed;
    navigate(location.pathname, { replace: true, state: null });
    void ask(seed, loadChat(key));
  }, [seed, key, readyKey, ask, navigate, location.pathname]);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const content = text.trim();
    if (!content || busy || !contribute) return;
    setText('');
    void ask(content, messages);
  };

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  const retry = async () => {
    if (!orgId || busy || messages.length === 0) return;
    setBusy(true);
    setError(null);
    const result = await sendChat(orgId, messages, framework);
    setBusy(false);
    if (result.error || !result.reply) setError(result.error ?? 'A IA não respondeu.');
    else
      setMessages([
        ...messages,
        { id: uid(), role: 'assistant', content: result.reply, at: Date.now() },
      ]);
  };

  const reset = () => {
    if (
      messages.length > 0 &&
      !window.confirm('Começar uma nova conversa? A atual será apagada deste navegador.')
    )
      return;
    if (key) clearChat(key);
    setMessages([]);
    setError(null);
  };

  const lastIsUser = messages.length > 0 && messages[messages.length - 1]?.role === 'user';

  return (
    <div className="page-stack">
      <PageIntro
        eyebrow="Conversa"
        title="Converse com a sua IA."
        description="Tire dúvidas, peça ideias e discuta estratégias. A IA conhece o perfil da empresa, a memória aprovada, as fontes e os documentos que ela já leu. Ela não consulta a internet."
        action={
          <StatusPill tone={docNames && docNames.length > 0 ? 'green' : 'violet'}>
            {docNames === null
              ? 'Verificando documentos'
              : `${docNames.length} documento${docNames.length === 1 ? '' : 's'} lido${docNames.length === 1 ? '' : 's'}`}
          </StatusPill>
        }
      />
      <section className="surface-card chat-card">
        <div className="chat-toolbar">
          <div className="chat-method">
            <label className="field-label" htmlFor="chat-framework">
              Método em foco (opcional)
            </label>
            <select
              id="chat-framework"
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
          </div>
          <button type="button" className="button button-quiet" onClick={reset} disabled={busy}>
            Nova conversa
          </button>
        </div>
        {docNames && docNames.length > 0 && (
          <small className="muted-line">Documentos que a IA leu: {docNames.join(' · ')}</small>
        )}
        {docNames && docNames.length === 0 && (
          <small className="muted-line">
            Nenhum documento lido ainda. Anexe o manual da marca ou um projeto em Memória ou
            Relatórios.
          </small>
        )}

        <div className="chat-log" aria-live="polite" ref={log}>
          {messages.length === 0 && (
            <div className="chat-empty">
              <strong>Como posso ajudar?</strong>
              <p className="muted-line">Comece por uma pergunta ou escolha um atalho:</p>
              <div className="chip-row">
                {STARTERS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    className="chip"
                    disabled={!contribute || busy}
                    onClick={() => setText(starter)}
                  >
                    {starter}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((message) => (
            <div key={message.id} data-msg={message.id} className={`chat-msg ${message.role}`}>
              <span className="chat-who">
                {message.role === 'user' ? 'Você' : 'MarketTrace AI'}
              </span>
              {message.role === 'assistant' ? (
                <Markdown text={message.content} />
              ) : (
                <p className="chat-user-text">{message.content}</p>
              )}
            </div>
          ))}
          {busy && (
            <div className="chat-msg assistant">
              <span className="chat-who">MarketTrace AI</span>
              <p className="muted-line">Pensando… pode levar alguns segundos.</p>
            </div>
          )}
        </div>

        {error && (
          <>
            <FormMessage tone="error">{error}</FormMessage>
            {lastIsUser && (
              <button
                type="button"
                className="button button-quiet"
                onClick={() => void retry()}
                disabled={busy}
              >
                Tentar de novo
              </button>
            )}
            <DiagnosticsCard compact />
          </>
        )}

        {contribute ? (
          <form className="chat-form" onSubmit={submit}>
            <textarea
              className="field-input"
              rows={3}
              maxLength={4000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKey}
              placeholder="Escreva sua mensagem. Enter envia, Shift+Enter quebra a linha."
              aria-label="Mensagem para a IA"
              disabled={busy}
            />
            <button className="button button-primary" disabled={busy || !text.trim()}>
              {busy ? 'Enviando…' : 'Enviar'}
            </button>
          </form>
        ) : (
          <p className="muted-line">Seu papel é somente leitura nesta empresa.</p>
        )}
        <small className="muted-line">
          A conversa fica salva só neste navegador. Confira números e datas antes de decidir: a IA
          não consulta a internet.
        </small>
      </section>
    </div>
  );
}
