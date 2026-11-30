/** Lê a mensagem de erro devolvida por uma Edge Function (corpo JSON com "error"). */
export async function functionError(
  error: unknown,
  fallback = 'Não foi possível concluir a análise de IA. Tente novamente.',
): Promise<string> {
  const context = (error as { context?: Response } | null)?.context;
  if (context && typeof context.json === 'function') {
    try {
      const body = (await context.json()) as { error?: string };
      if (body.error) return body.error;
    } catch {
      /* corpo ilegível: usa a mensagem genérica */
    }
  }
  return fallback;
}
