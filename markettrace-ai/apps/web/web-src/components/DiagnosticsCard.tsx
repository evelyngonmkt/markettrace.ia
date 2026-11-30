import { useState } from 'react';

import { useOrg } from '../org/OrgContext';
import { runDiagnostics, type Check } from '../lib/diagnostics';
import { FormMessage, StatusPill } from './ui';

export function DiagnosticsCard({ compact = false }: { compact?: boolean }) {
  const { current } = useOrg();
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    setChecks(await runDiagnostics(current?.organization.id));
    setBusy(false);
  };

  const failing = checks?.filter((c) => c.status === 'fail') ?? [];

  return (
    <div className={compact ? 'diagnostics compact' : 'surface-card company-card-main diagnostics'}>
      {!compact && (
        <>
          <span className="eyebrow">Diagnóstico</span>
          <h3>Verificar sistema</h3>
          <p className="muted-line">
            Testa o banco, os arquivos e as funções de IA e diz exatamente o que falta. O teste do
            modelo faz uma chamada mínima à IA.
          </p>
        </>
      )}
      <button
        type="button"
        className="button button-quiet"
        disabled={busy}
        onClick={() => void run()}
      >
        {busy ? 'Verificando…' : checks ? 'Verificar de novo' : 'Verificar agora'}
      </button>
      {checks && failing.length === 0 && (
        <FormMessage tone="info">
          Tudo certo: banco, arquivos e funções de IA estão funcionando.
        </FormMessage>
      )}
      {checks && failing.length > 0 && (
        <FormMessage tone="error">
          {failing.length === 1
            ? 'Encontrei 1 problema.'
            : `Encontrei ${failing.length} problemas.`}
        </FormMessage>
      )}
      {checks && (
        <ul className="item-list">
          {checks.map((check) => (
            <li className="item-row" key={check.id}>
              <div className="item-head">
                <strong>{check.label}</strong>
                <StatusPill tone={check.status === 'ok' ? 'green' : 'violet'}>
                  {check.status === 'ok' ? 'OK' : 'Atenção'}
                </StatusPill>
              </div>
              <small className="muted-line">
                {check.group} · {check.detail}
              </small>
              {check.fix && <p className="item-body">{check.fix}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
