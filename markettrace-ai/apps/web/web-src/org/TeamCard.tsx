import { useCallback, useEffect, useState, type FormEvent } from 'react';

import { useAuth } from '../auth/AuthContext';
import { Users } from '../components/icons';
import { EmptyState, FormMessage, StatusPill } from '../components/ui';
import { cancelInvite, inviteMember, loadInvites, removeMember, setMemberRole } from '../lib/team';
import {
  roleDescriptions,
  roleLabels,
  roleOrder,
  type Invite,
  type Member,
  type OrgRole,
} from '../lib/types';
import { useOrg } from './OrgContext';

export function TeamCard({ orgId, canManage }: { orgId: string; canManage: boolean }) {
  const { user } = useAuth();
  const { loadMembers } = useOrg();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<OrgRole>('member');

  const reload = useCallback(async () => {
    const result = await loadMembers(orgId);
    setMembers(result.members);
    setError(result.error);
    if (canManage) setInvites((await loadInvites(orgId)).invites);
  }, [orgId, canManage, loadMembers]);

  useEffect(() => {
    setMembers(null);
    setNotice(null);
    void reload();
  }, [reload]);

  const run = async (action: () => Promise<{ error: string | null }>, done?: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await action();
    setBusy(false);
    if (result.error) setError(result.error);
    else if (done) setNotice(done);
    await reload();
  };

  const onInvite = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await inviteMember(orgId, email, role);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setEmail('');
    setNotice(
      result.outcome === 'added'
        ? 'Pessoa adicionada à equipe. Ela já tem acesso.'
        : 'Convite criado. Peça para a pessoa criar a conta com este e-mail: ela entra na equipe sozinha, no primeiro acesso.',
    );
    await reload();
  };

  return (
    <div className="surface-card team-card">
      <div className="card-heading">
        <div>
          <span className="eyebrow">Equipe</span>
          <h3>Quem pensa com você.</h3>
        </div>
        <Users size={19} />
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
      {notice && <FormMessage tone="info">{notice}</FormMessage>}
      {members === null && !error && <p className="muted-line">Carregando equipe…</p>}
      {members !== null && members.length === 0 && (
        <EmptyState
          icon={Users}
          eyebrow="Nenhum membro"
          title="Nenhuma pessoa encontrada"
          description="Algo está inconsistente: o workspace deveria ter ao menos um Super admin."
        />
      )}
      {members !== null && members.length > 0 && (
        <ul className="member-list">
          {members.map((member) => {
            const self = member.user_id === user?.id;
            return (
              <li className="member-row" key={member.user_id}>
                <span className="profile-avatar">
                  {(member.full_name ?? member.email ?? '?').charAt(0).toUpperCase()}
                </span>
                <span className="member-meta">
                  <strong>
                    {member.full_name ?? member.email?.split('@')[0] ?? 'Sem nome'}
                    {self && ' (você)'}
                  </strong>
                  <small>{member.email ?? ''}</small>
                </span>
                {canManage ? (
                  <span className="member-actions">
                    <select
                      className="field-input member-role"
                      aria-label={`Acesso de ${member.full_name ?? member.email ?? 'pessoa'}`}
                      value={member.role}
                      disabled={busy}
                      onChange={(e) =>
                        void run(
                          () => setMemberRole(orgId, member.user_id, e.target.value as OrgRole),
                          'Acesso atualizado.',
                        )
                      }
                    >
                      {roleOrder.map((r) => (
                        <option key={r} value={r}>
                          {roleLabels[r]}
                        </option>
                      ))}
                    </select>
                    {!self && (
                      <button
                        type="button"
                        className="link-button danger"
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm(`Remover ${member.email ?? 'esta pessoa'} da equipe?`))
                            void run(() => removeMember(orgId, member.user_id), 'Pessoa removida.');
                        }}
                      >
                        Remover
                      </button>
                    )}
                  </span>
                ) : (
                  <StatusPill tone={member.role === 'owner' ? 'violet' : 'neutral'}>
                    {roleLabels[member.role]}
                  </StatusPill>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canManage && invites.length > 0 && (
        <>
          <span className="eyebrow team-sub">Convites pendentes</span>
          <ul className="member-list">
            {invites.map((invite) => (
              <li className="member-row" key={invite.id}>
                <span className="member-meta">
                  <strong>{invite.email}</strong>
                  <small>Aguardando a pessoa criar a conta</small>
                </span>
                <StatusPill>{roleLabels[invite.role]}</StatusPill>
                <button
                  type="button"
                  className="link-button danger"
                  disabled={busy}
                  onClick={() => void run(() => cancelInvite(invite.id), 'Convite cancelado.')}
                >
                  Cancelar
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {canManage ? (
        <form className="invite-form" onSubmit={onInvite}>
          <span className="eyebrow team-sub">Adicionar pessoa</span>
          <label className="field-label" htmlFor="invite-email">
            E-mail
          </label>
          <input
            id="invite-email"
            className="field-input"
            type="email"
            autoComplete="off"
            placeholder="nome@empresa.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <label className="field-label" htmlFor="invite-role">
            Acesso
          </label>
          <select
            id="invite-role"
            className="field-input"
            value={role}
            onChange={(e) => setRole(e.target.value as OrgRole)}
          >
            {roleOrder.map((r) => (
              <option key={r} value={r}>
                {roleLabels[r]}
              </option>
            ))}
          </select>
          <button className="button button-primary" type="submit" disabled={busy || !email.trim()}>
            Adicionar à equipe
          </button>
        </form>
      ) : (
        <p className="muted-line">Só o Super admin adiciona pessoas e define acessos.</p>
      )}
      <dl className="role-guide">
        {roleOrder.map((r) => (
          <div key={r}>
            <dt>{roleLabels[r]}</dt>
            <dd>{roleDescriptions[r]}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
