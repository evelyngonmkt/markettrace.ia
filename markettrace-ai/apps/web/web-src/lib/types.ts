export type OrgRole = 'owner' | 'admin' | 'member' | 'viewer';

export type Organization = {
  id: string;
  name: string;
  segment: string | null;
  website: string | null;
  main_goal: string | null;
  logo_path: string | null;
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
  owner: 'Super admin',
  admin: 'Admin',
  member: 'Editor',
  viewer: 'Leitor',
};

export const roleDescriptions: Record<OrgRole, string> = {
  owner: 'Acesso total, inclusive configurar o app, a empresa e a equipe.',
  admin: 'Aprova a memória, gerencia documentos e análises. Não configura o app.',
  member:
    'Gera análises, conversa com a IA, adiciona fontes e documentos. A memória vai para aprovação.',
  viewer: 'Só consulta o que a equipe já produziu.',
};

export const roleOrder: OrgRole[] = ['owner', 'admin', 'member', 'viewer'];

export type Invite = { id: string; email: string; role: OrgRole; created_at: string };

/** Quem configura o app: dados da empresa, logomarca e equipe (espelha a RLS do banco). */
export function canEditOrganization(role: OrgRole | undefined): boolean {
  return role === 'owner';
}

export const canManageTeam = canEditOrganization;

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

export type AnalysisStatus = 'none' | 'running' | 'done' | 'error';
export type ResearchSource = {
  id: string;
  title: string;
  url: string | null;
  finding: string | null;
  created_by: string;
  created_at: string;
  analysis_status: AnalysisStatus;
  analysis_markdown: string | null;
  analysis_error: string | null;
  analysis_model: string | null;
  analyzed_at: string | null;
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

export type DocumentKind = 'brand_manual' | 'reference' | 'report_source';
export type ExtractionStatus = 'pending' | 'done' | 'error' | 'unsupported';
export type DocumentRecord = {
  id: string;
  kind: DocumentKind;
  name: string;
  mime_type: string;
  size_bytes: number;
  storage_path: string;
  extraction_status: ExtractionStatus;
  extraction_error: string | null;
  use_in_ai: boolean;
  created_by: string;
  created_at: string;
};

/** Métodos que a IA domina. Os ids precisam ser os mesmos da Edge Function run-brief. */
export const frameworkOptions: { id: string; label: string; hint: string }[] = [
  {
    id: '',
    label: 'Livre (a IA escolhe)',
    hint: 'A IA aplica o método que combinar com a pergunta.',
  },
  {
    id: 'plano_empresa',
    label: 'Plano de empresa',
    hint: 'Viabilidade, modelo de receita, mercado, operação e projeções.',
  },
  {
    id: 'plano_gestao',
    label: 'Plano de gestão',
    hint: 'Metas, recursos, KPIs e rotinas da equipe.',
  },
  { id: 'estrategia', label: 'Estratégia', hint: 'Onde jogar, como vencer e o que não fazer.' },
  { id: 'pdca', label: 'PDCA', hint: 'Planejar, executar, checar e agir (melhoria contínua).' },
  {
    id: '5w2h',
    label: '5W2H',
    hint: 'Plano de ação: o quê, por quê, onde, quando, quem, como e quanto custa.',
  },
  {
    id: 'pesquisa_mercado',
    label: 'Pesquisa de mercado',
    hint: 'Consumidores, concorrentes e tendências para reduzir risco.',
  },
  {
    id: 'foco_cliente',
    label: 'Foco no cliente',
    hint: 'Personas, dores, ganhos e decisões centradas no cliente.',
  },
  {
    id: 'cx',
    label: 'Experiência do cliente (CX)',
    hint: 'Jornada, pontos de contato, atritos e métricas.',
  },
  { id: 'branding', label: 'Branding', hint: 'Gestão visual, verbal e emocional da marca.' },
  {
    id: 'planejamento_marca',
    label: 'Planejamento de marca',
    hint: 'Propósito, valores, personalidade e tom de voz.',
  },
  {
    id: 'posicionamento',
    label: 'Posicionamento de marca',
    hint: 'O espaço único da marca frente aos concorrentes.',
  },
  {
    id: 'brand_equity',
    label: 'Força de marca (Brand Equity)',
    hint: 'Reconhecimento, fidelidade e valor percebido.',
  },
];
