import type { ReactNode } from 'react';

function inline(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, index) =>
      part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
        <strong key={index}>{part.slice(2, -2)}</strong>
      ) : (
        part
      ),
    );
}

/** Renderizador mínimo e seguro (sem HTML): títulos, listas, negrito e parágrafos. */
export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = (key: number) => {
    if (list.length > 0) {
      blocks.push(
        <ul key={`l${key}`}>
          {list.map((item, i) => (
            <li key={i}>{inline(item)}</li>
          ))}
        </ul>,
      );
      list = [];
    }
  };
  text.split('\n').forEach((raw, index) => {
    const line = raw.trimEnd();
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line) ?? /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet) {
      list.push(bullet[1] ?? '');
      return;
    }
    flush(index);
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const Tag = (heading[1]!.length <= 2 ? 'h3' : 'h4') as 'h3' | 'h4';
      blocks.push(<Tag key={index}>{inline(heading[2] ?? '')}</Tag>);
    } else if (line.trim() !== '') {
      blocks.push(<p key={index}>{inline(line)}</p>);
    }
  });
  flush(text.length);
  return <div className="markdown">{blocks}</div>;
}
