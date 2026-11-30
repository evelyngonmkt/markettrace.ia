export type OrgRole = 'owner' | 'admin' | 'member' | 'viewer';

export type Organization = {
  id: string;
  name: string;
  segment: string | null;
  website: string | null;
  main_goal: string | null;
  created_at: string;
};

export type Membership = { role: OrgRole; organization: Organization };

export type Member = {
  user_id: string;
  role: OrgRole;
  full_name: string | null;
  email: string | null;
};

export type OrganizationInput = {
  name: string;
  segment: string;
  website: string;
  main_goal: string;
};

export const roleLabels: Record<OrgRole, string> = {
  owner: 'Dono(a)',
  admin: 'Administrador(a)',
  member: 'Membro',
  viewer: 'Leitor(a)',
};

/** Quem pode editar os dados da empresa (espelha a regra de RLS do banco). */
export function canEditOrganization(role: OrgRole | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

export type MemoryStatus = 'pending' | 'approved' | 'archived';
export type MemoryItem = {
  id: string;
  title: string;
  content: string;
  category: string | null;
  status: MemoryStatus;
  version: number;
  created_by: string;
  updated_at: string;
};

export type BriefStatus = 'running' | 'done' | 'error';
export type Brief = {
  id: string;
  question: string;
  context: string | null;
  status: BriefStatus;
  result_markdown: string | null;
  error_message: string | null;
  model: string | null;
  created_at: string;
};

export type Report = {
  id: string;
  brief_id: string | null;
  title: string;
  content_markdown: string;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type ResearchSource = {
  id: string;
  title: string;
  url: string | null;
  finding: string;
  created_by: string;
  created_at: string;
};

export const memoryStatusLabels: Record<MemoryStatus, string> = {
  pending: 'Aguardando aprovação',
  approved: 'Aprovada',
  archived: 'Arquivada',
};

/** Quem pode criar conteúdo (memória pendente, briefs, relatórios, fontes). */
export function canContribute(role: OrgRole | undefined): boolean {
  return role === 'owner' || role === 'admin' || role === 'member';
}

/** Quem pode aprovar e arquivar memória. */
export function canApproveMemory(role: OrgRole | undefined): boolean {
  return role === 'owner' || role === 'admin';
}
