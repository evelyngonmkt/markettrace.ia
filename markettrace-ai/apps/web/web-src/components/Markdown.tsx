import type { ReactNode } from 'react';

import { isRule, isTableLine, parseTable, tokenizeInline } from '../lib/markdown';

function inline(text: string): ReactNode[] {
  return tokenizeInline(text).map((part, index) => {
    if (part.type === 'strong') return <strong key={index}>{part.value}</strong>;
    if (part.type === 'em') return <em key={index}>{part.value}</em>;
    if (part.type === 'code') return <code key={index}>{part.value}</code>;
    return part.value;
  });
}

/** Renderizador mínimo e seguro (sem HTML): títulos, listas, tabelas, citações, negrito e itálico. */
export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  let ordered = false;
  const flush = (key: number) => {
    if (list.length > 0) {
      const items = list.map((item, i) => <li key={i}>{inline(item)}</li>);
      blocks.push(ordered ? <ol key={`l${key}`}>{items}</ol> : <ul key={`l${key}`}>{items}</ul>);
      list = [];
    }
  };
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const line = (lines[index] ?? '').trimEnd();
    if (isTableLine(line)) {
      let end = index;
      while (end + 1 < lines.length && isTableLine(lines[end + 1] ?? '')) end += 1;
      const table = parseTable(lines.slice(index, end + 1));
      if (table) {
        flush(index);
        blocks.push(
          <div className="md-table-wrap" key={`t${index}`}>
            <table className="md-table">
              <thead>
                <tr>
                  {table.head.map((cell, i) => (
                    <th key={i}>{inline(cell)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, i) => (
                      <td key={i}>{inline(cell)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
        index = end;
        continue;
      }
    }
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const numbered = bullet ? null : /^\s*\d+[.)]\s+(.*)$/.exec(line);
    const item = bullet ?? numbered;
    if (item && !isRule(line)) {
      const isOrdered = Boolean(numbered);
      if (list.length > 0 && ordered !== isOrdered) flush(index);
      ordered = isOrdered;
      list.push(item[1] ?? '');
      continue;
    }
    flush(index);
    if (isRule(line)) {
      blocks.push(<hr key={index} />);
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    const quote = /^>\s?(.*)$/.exec(line);
    if (heading) {
      const Tag = (heading[1]!.length <= 2 ? 'h3' : 'h4') as 'h3' | 'h4';
      blocks.push(<Tag key={index}>{inline(heading[2] ?? '')}</Tag>);
    } else if (quote) {
      blocks.push(<blockquote key={index}>{inline(quote[1] ?? '')}</blockquote>);
    } else if (line.trim() !== '') {
      blocks.push(<p key={index}>{inline(line)}</p>);
    }
  }
  flush(text.length);
  return <div className="markdown">{blocks}</div>;
}
