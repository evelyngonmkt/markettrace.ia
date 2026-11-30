import { friendlyError } from './messages';
import { supabase } from './supabase';
import type { Invite, OrgRole } from './types';

type Result = { error: string | null };
const OFF = 'O acesso ainda não foi configurado.';

/** Erros das funções de equipe já vêm em português do banco; o resto passa pelo tradutor geral. */
export function teamError(error: { message?: string; code?: string }): string {
  if (error.code === '42883' || error.code === 'PGRST202')
    return 'A equipe ainda não está ativa no banco. Rode o SQL 0008 no Supabase.';
  if (['42501', '23505', '23514', '22023', 'P0002'].includes(error.code ?? '') && error.message)
    return error.message;
  return friendlyError(error);
}

export async function inviteMember(
  orgId: string,
  email: string,
  role: OrgRole,
): Promise<{ error: string | null; outcome: 'added' | 'invited' | null }> {
  if (!supabase) return { error: OFF, outcome: null };
  const { data, error } = await supabase.rpc('invite_member', {
    p_org: orgId,
    p_email: email,
    p_role: role,
  });
  if (error) return { error: teamError(error), outcome: null };
  return { error: null, outcome: data === 'added' ? 'added' : 'invited' };
}

export async function loadInvites(
  orgId: string,
): Promise<{ invites: Invite[]; error: string | null }> {
  if (!supabase) return { invites: [], error: OFF };
  const { data, error } = await supabase
    .from('organization_invites')
    .select('id, email, role, created_at')
    .eq('organization_id', orgId)
    .order('created_at', { ascending: false });
  // Antes do SQL 0008 a tabela não existe: a lista só fica vazia, sem alarme.
  if (error) return { invites: [], error: error.code === '42P01' ? null : teamError(error) };
  return { invites: (data ?? []) as Invite[], error: null };
}

export async function cancelInvite(id: string): Promise<Result> {
  if (!supabase) return { error: OFF };
  const { error } = await supabase.rpc('cancel_invite', { p_invite: id });
  return { error: error ? teamError(error) : null };
}

export async function setMemberRole(orgId: string, userId: string, role: OrgRole): Promise<Result> {
  if (!supabase) return { error: OFF };
  const { error } = await supabase.rpc('set_member_role', {
    p_org: orgId,
    p_user: userId,
    p_role: role,
  });
  return { error: error ? teamError(error) : null };
}

export async function removeMember(orgId: string, userId: string): Promise<Result> {
  if (!supabase) return { error: OFF };
  const { error } = await supabase.rpc('remove_member', { p_org: orgId, p_user: userId });
  return { error: error ? teamError(error) : null };
}

/** Logo após o login: entra nas equipes para as quais o e-mail tem convite. Silencioso se o SQL 0008 ainda não rodou. */
export async function acceptMyInvites(): Promise<number> {
  if (!supabase) return 0;
  const { data, error } = await supabase.rpc('accept_my_invites');
  return error || typeof data !== 'number' ? 0 : data;
}
