import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

/** Cena de abertura da marca: traço que sai do ruído, passa pelo M e termina no ponto. */
const NOISE = 'M40 211H250L310 161L380 243L450 183L500 205L520 211H563';
const RISE = 'M764 211L880 168L976 188L1040 120L1104 140L1160 40';
const NODES: Array<[number, number]> = [
  [880, 168],
  [976, 188],
  [1040, 120],
  [1104, 140],
];

const CHIPS = [
  { label: 'ROAS', mark: '↑', x: 7, y: 20, tone: 'signal', delay: 1.6 },
  { label: 'Posts agendados', mark: '', x: 34, y: 8, tone: 'tide', delay: 1.9 },
  { label: 'IA · próxima pauta', mark: '', x: 62, y: 2, tone: 'signal', delay: 2.2 },
  { label: 'CPL', mark: '↓', x: 84, y: 72, tone: 'pollen', delay: 2.5 },
] as const;

export function HeroScene({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    const onMove = (event: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = el.getBoundingClientRect();
        el.style.setProperty('--px', String(((event.clientX - box.left) / box.width - 0.5) * 2));
        el.style.setProperty('--py', String(((event.clientY - box.top) / box.height - 0.5) * 2));
      });
    };
    const onLeave = () => {
      el.style.setProperty('--px', '0');
      el.style.setProperty('--py', '0');
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <section className="hero-scene" ref={ref}>
      <div className="hero-dots" aria-hidden="true" />
      <div className="hero-stage" aria-hidden="true">
        <svg viewBox="0 0 1200 300" preserveAspectRatio="xMidYMid meet">
          <path className="hs-line hs-noise" d={NOISE} pathLength={1} />
          <path className="hs-line hs-rise" d={RISE} pathLength={1} />
          {NODES.map(([cx, cy], i) => (
            <circle
              className="hs-node"
              key={cx}
              cx={cx}
              cy={cy}
              r={9}
              style={{ animationDelay: `${1.5 + i * 0.18}s` }}
            />
          ))}
          <g transform="translate(540 40) scale(1.9)">
            <path className="hs-m" d="M12 90V14l36 42 36-42v54q0 22 22 22" pathLength={1} />
          </g>
          <circle className="hs-dot" cx={764} cy={211} r={20} />
        </svg>
        {CHIPS.map((chip) => (
          <span
            key={chip.label}
            className={`hs-chip hs-${chip.tone}`}
            style={{ left: `${chip.x}%`, top: `${chip.y}%`, animationDelay: `${chip.delay}s` }}
          >
            <i />
            {chip.label}
            {chip.mark && <b>{chip.mark}</b>}
          </span>
        ))}
      </div>
      <p className="hero-wordmark" aria-label="markettrace">
        <span>
          markettrace<b>.</b>
        </span>
      </p>
      <div className="hero-copy">{children}</div>
    </section>
  );
}
