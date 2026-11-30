import { functionError } from './functions';
import { supabase } from './supabase';
import type { DocumentKind } from './types';

export type ChatMessage = { id: string; role: 'user' | 'assistant'; content: string; at: number };

const MAX_STORED = 60;

export const chatStorageKey = (orgId: string, userId: string) => `mt-chat:${orgId}:${userId}`;

/** O histórico fica só neste navegador (por empresa e usuário); falhas de armazenamento são ignoradas. */
export function loadChat(key: string): ChatMessage[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const data = JSON.parse(raw) as unknown;
    if (!Array.isArray(data)) return [];
    return data
      .filter(
        (m): m is ChatMessage =>
          !!m &&
          typeof m === 'object' &&
          ((m as ChatMessage).role === 'user' || (m as ChatMessage).role === 'assistant') &&
          typeof (m as ChatMessage).content === 'string' &&
          typeof (m as ChatMessage).id === 'string',
      )
      .slice(-MAX_STORED);
  } catch {
    return [];
  }
}

export function saveChat(key: string, messages: ChatMessage[]): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(messages.slice(-MAX_STORED)));
  } catch {
    /* sem armazenamento disponível: a conversa continua só na tela */
  }
}

export function clearChat(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignorado */
  }
}

const kindText: Record<DocumentKind, string> = {
  brand_manual: 'o manual da marca',
  reference: 'um documento de apoio',
  report_source: 'um documento',
};

/** Mensagem automática enviada quando a IA termina de ler um documento: ela responde o que entendeu. */
export function documentSeed(name: string, kind: DocumentKind): string {
  const safe = name.replace(/[\r\n"]/g, ' ').slice(0, 120);
  return `Acabei de anexar ${kindText[kind]}: "${safe}". Me diga o que você entendeu dele: o que é, os pontos principais e o que isso muda no marketing da empresa. Aponte dúvidas ou lacunas e sugira o próximo passo.`;
}

export type ChatResult = { reply: string | null; error: string | null; model: string | null };

/** Envia o histórico à Edge Function (modo conversa) e devolve a resposta da IA. */
export async function sendChat(
  orgId: string,
  history: Pick<ChatMessage, 'role' | 'content'>[],
  framework?: string,
): Promise<ChatResult> {
  if (!supabase) return { reply: null, error: 'O acesso ainda não foi configurado.', model: null };
  const { data, error } = await supabase.functions.invoke('run-brief', {
    body: {
      organization_id: orgId,
      mode: 'chat',
      messages: history.map(({ role, content }) => ({ role, content })),
      framework: framework || undefined,
    },
  });
  if (error) return { reply: null, error: await functionError(error), model: null };
  const body = (data ?? {}) as { reply?: string; model?: string };
  if (!body.reply) return { reply: null, error: 'A IA não devolveu resposta.', model: null };
  return { reply: body.reply, error: null, model: body.model ?? null };
}
