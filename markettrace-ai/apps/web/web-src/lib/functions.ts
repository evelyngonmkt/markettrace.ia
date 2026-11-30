const WHERE = 'Abra Conta → Verificar sistema para ver exatamente o que falta.';

/** Lê a mensagem de erro devolvida por uma Edge Function e explica falhas de infraestrutura. */
export async function functionError(
  error: unknown,
  fallback = 'Não foi possível concluir a análise de IA. Tente novamente.',
): Promise<string> {
  const name = (error as { name?: string } | null)?.name ?? '';
  const context = (error as { context?: Response } | null)?.context;
  if (context && typeof context.json === 'function') {
    const status = context.status;
    try {
      const body = (await context.json()) as { error?: string };
      if (body.error) return body.error;
    } catch {
      /* corpo ilegível: decide pelo status */
    }
    if (status === 404)
      return `A função não foi encontrada no Supabase (ela não foi criada ou o nome é outro). ${WHERE}`;
    if (typeof status === 'number' && status >= 500)
      return `A função falhou ao iniciar no Supabase (erro interno). ${WHERE}`;
  }
  if (name === 'FunctionsFetchError' || name === 'FunctionsRelayError')
    return `Não consegui falar com a função no Supabase (ela pode não ter sido criada ou falhou ao iniciar). ${WHERE}`;
  return fallback;
}
