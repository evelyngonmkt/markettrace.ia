/** Ajudantes puros para tabelas Markdown (usados por components/Markdown.tsx). */

export function isTableLine(line: string): boolean {
  const t = line.trim();
  return t.startsWith('|') && t.indexOf('|', 1) > 0;
}

export function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

export function splitTableRow(line: string): string[] {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|')) t = t.slice(0, -1);
  return t.split('|').map((cell) => cell.trim());
}

/** Converte linhas consecutivas de tabela em cabeçalho + linhas. Sem separador, devolve null. */
export function parseTable(lines: string[]): { head: string[]; rows: string[][] } | null {
  if (lines.length < 2 || !isTableSeparator(lines[1] ?? '')) return null;
  const head = splitTableRow(lines[0] ?? '');
  const rows = lines.slice(2).map((line) => {
    const cells = splitTableRow(line);
    while (cells.length < head.length) cells.push('');
    return cells.slice(0, head.length);
  });
  return { head, rows };
}

export type Inline = { type: 'text' | 'strong' | 'em' | 'code'; value: string };

/** Quebra um trecho em texto, **negrito**, *itálico* / _itálico_ e `código`. Sem HTML. */
export function tokenizeInline(text: string): Inline[] {
  const parts = text.split(
    /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|(?<![\w])_[^_\s][^_]*_(?![\w]))/g,
  );
  const out: Inline[] = [];
  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4)
      out.push({ type: 'strong', value: part.slice(2, -2) });
    else if (part.startsWith('`') && part.endsWith('`') && part.length > 2)
      out.push({ type: 'code', value: part.slice(1, -1) });
    else if (
      (part.startsWith('*') && part.endsWith('*') && part.length > 2) ||
      (part.startsWith('_') && part.endsWith('_') && part.length > 2)
    )
      out.push({ type: 'em', value: part.slice(1, -1) });
    else out.push({ type: 'text', value: part });
  }
  return out;
}

/** Linha horizontal: ---, *** ou ___ (3 ou mais). */
export function isRule(line: string): boolean {
  return /^\s*([-*_])(\s*\1){2,}\s*$/.test(line);
}
