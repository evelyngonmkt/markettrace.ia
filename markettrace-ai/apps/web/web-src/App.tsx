import { useEffect, useState } from 'react';
import { NavLink, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';

import {
  Activity,
  ArrowRight,
  BrainCircuit,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardPenLine,
  Database,
  FileText,
  Gauge,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  X,
} from './components/icons';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { RequireAuth, RequireOrganization } from './auth/Gates';
import { Login } from './auth/Login';
import { ResetPassword } from './auth/ResetPassword';
import { OrgLogo } from './components/OrgLogo';
import { Brand, PageIntro, StatusPill } from './components/ui';
import { supabase } from './lib/supabase';
import { roleLabels } from './lib/types';
import { OrgProvider, useOrg } from './org/OrgContext';
import { Account } from './pages/Account';
import { Chat } from './pages/Chat';
import { Intelligence } from './pages/Intelligence';
import { Memory } from './pages/Memory';
import { Reports } from './pages/Reports';
import { Research } from './pages/Research';
import { Company, NewCompany } from './pages/Company';

type IconComponent = typeof LayoutDashboard;

type NavItem = {
  label: string;
  path: string;
  icon: IconComponent;
  badge?: string;
};

const primaryNavigation: NavItem[] = [
  { label: 'Dashboard', path: '/', icon: LayoutDashboard },
  { label: 'Inteligência', path: '/intelligence', icon: BrainCircuit, badge: 'core' },
  { label: 'Conversa', path: '/chat', icon: MessageSquare },
  { label: 'Pesquisa de mercado', path: '/research', icon: Search },
  { label: 'Memória empresarial', path: '/memory', icon: Database },
  { label: 'Relatórios', path: '/reports', icon: FileText },
];

const workspaceNavigation: NavItem[] = [
  { label: 'Empresa e equipe', path: '/company', icon: Building2 },
  { label: 'Minha conta', path: '/settings', icon: Settings2 },
];

const pageTitles: Record<string, string> = {
  '/': 'Dashboard',
  '/intelligence': 'Inteligência',
  '/chat': 'Conversa',
  '/research': 'Pesquisa de mercado',
  '/memory': 'Memória empresarial',
  '/reports': 'Relatórios',
  '/company': 'Empresa e equipe',
  '/company/new': 'Nova empresa',
  '/settings': 'Minha conta',
};

function SidebarNav({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  return (
    <nav className="side-nav" aria-label="Navegação principal">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.path}
            className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}
            to={item.path}
            end={item.path === '/'}
            onClick={onNavigate}
          >
            <Icon size={18} strokeWidth={1.8} />
            <span>{item.label}</span>
            {item.badge && <span className="nav-badge">{item.badge}</span>}
          </NavLink>
        );
      })}
    </nav>
  );
}

function Sidebar({ mobileOpen, onClose }: { mobileOpen: boolean; onClose: () => void }) {
  const { memberships, current, select } = useOrg();
  const { signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const name = current?.organization.name ?? 'Workspace';

  return (
    <>
      <div className={`sidebar-backdrop${mobileOpen ? ' visible' : ''}`} onClick={onClose} />
      <aside className={`sidebar${mobileOpen ? ' mobile-open' : ''}`}>
        <div className="sidebar-topline">
          <Brand />
          <button className="icon-button mobile-close" onClick={onClose} aria-label="Fechar menu">
            <X size={19} />
          </button>
        </div>

        <div className="workspace-wrap">
          <button
            type="button"
            className="workspace-switcher"
            aria-haspopup="listbox"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span className="workspace-avatar">
              <OrgLogo path={current?.organization.logo_path} name={name} />
            </span>
            <span className="workspace-meta">
              <small>Empresa</small>
              <strong>{name}</strong>
            </span>
            <ChevronDown size={15} />
          </button>
          {menuOpen && (
            <div className="workspace-menu" role="listbox" aria-label="Empresas">
              {memberships.map((m) => (
                <button
                  key={m.organization.id}
                  type="button"
                  role="option"
                  aria-selected={m.organization.id === current?.organization.id}
                  className={`workspace-option${m.organization.id === current?.organization.id ? ' active' : ''}`}
                  onClick={() => {
                    select(m.organization.id);
                    setMenuOpen(false);
                    onClose();
                  }}
                >
                  <span>{m.organization.name}</span>
                  <small>{roleLabels[m.role]}</small>
                </button>
              ))}
              <NavLink
                className="workspace-add"
                to="/company/new"
                onClick={() => {
                  setMenuOpen(false);
                  onClose();
                }}
              >
                <Plus size={14} /> Nova empresa
              </NavLink>
            </div>
          )}
        </div>

        <div className="nav-section-label">Produto</div>
        <SidebarNav items={primaryNavigation} onNavigate={onClose} />

        <div className="nav-section-label workspace-label">Workspace</div>
        <SidebarNav items={workspaceNavigation} onNavigate={onClose} />

        <div className="sidebar-spacer" />
        <div className="sidebar-footer">
          <button type="button" className="help-link sign-out-link" onClick={() => void signOut()}>
            <LogOut size={16} />
            Sair da conta
          </button>
        </div>
      </aside>
    </>
  );
}

function Topbar({ onMenu }: { onMenu: () => void }) {
  const { pathname } = useLocation();
  const { current } = useOrg();
  const { displayName: label } = useAuth();
  const title = pageTitles[pathname] ?? 'MarketTrace AI';

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button className="icon-button menu-button" onClick={onMenu} aria-label="Abrir menu">
          <Menu size={19} />
        </button>
        <div className="breadcrumbs">
          <span>{current?.organization.name ?? 'Workspace'}</span>
          <ChevronRight size={14} />
          <strong>{title}</strong>
        </div>
      </div>
      <div className="topbar-actions">
        {current && (
          <span className="environment-chip">
            <i /> {roleLabels[current.role]}
          </span>
        )}
        <NavLink className="profile-chip" to="/settings" aria-label="Minha conta">
          <span className="profile-avatar">{label.charAt(0).toUpperCase()}</span>
          <span className="profile-name">{label}</span>
        </NavLink>
      </div>
    </header>
  );
}

function AppShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => {
    const page = pageTitles[pathname];
    document.title = page ? `${page} — MarketTrace AI` : 'MarketTrace AI';
  }, [pathname]);

  return (
    <div className="app-shell">
      <Sidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      <div className="app-content">
        <Topbar onMenu={() => setMobileOpen(true)} />
        <main className="page-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function FlowTrack() {
  const steps = [
    {
      label: 'Brief de negócio',
      caption: 'Ponto de partida',
      icon: ClipboardPenLine,
      state: 'active',
    },
    { label: 'Pesquisa', caption: 'Sinais externos', icon: Search, state: 'next' },
    { label: 'Contexto', caption: 'Memória da empresa', icon: Database, state: 'next' },
    { label: 'Relatório', caption: 'Decisão fundamentada', icon: FileText, state: 'next' },
  ];

  return (
    <div className="flow-track">
      {steps.map((step, index) => {
        const Icon = step.icon;
        return (
          <div className="flow-step-wrap" key={step.label}>
            <div className={`flow-step ${step.state}`}>
              <span className="flow-icon">
                <Icon size={18} />
              </span>
              <span className="flow-copy">
                <strong>{step.label}</strong>
                <small>{step.caption}</small>
              </span>
            </div>
            {index < steps.length - 1 && <span className="flow-line" />}
          </div>
        );
      })}
    </div>
  );
}

function useCounts(orgId: string | undefined) {
  const [counts, setCounts] = useState({ memory: '…', briefs: '…', reports: '…', sources: '…' });
  useEffect(() => {
    if (!supabase || !orgId) return;
    let active = true;
    const count = async (table: string, approvedOnly = false) => {
      let query = supabase!
        .from(table)
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', orgId);
      if (approvedOnly) query = query.eq('status', 'approved');
      const { count: n, error } = await query;
      return error ? '—' : String(n ?? 0);
    };
    void Promise.all([
      count('memory_items', true),
      count('briefs'),
      count('reports'),
      count('research_sources'),
    ]).then(([memory, briefs, reports, sources]) => {
      if (active)
        setCounts({ memory: memory!, briefs: briefs!, reports: reports!, sources: sources! });
    });
    return () => {
      active = false;
    };
  }, [orgId]);
  return counts;
}

function Dashboard() {
  const { current } = useOrg();
  const counts = useCounts(current?.organization.id);
  return (
    <div className="page-stack">
      <PageIntro
        eyebrow="Visão geral · 01"
        title="Transforme sinais em decisões sólidas."
        description="A MarketTrace AI organiza o caminho entre o seu desafio de negócio, o mercado e uma recomendação fundamentada."
        action={
          <NavLink className="button button-quiet" to="/intelligence">
            <Sparkles size={16} /> Explorar inteligência <ArrowRight size={16} />
          </NavLink>
        }
      />

      <section className="hero-panel">
        <div className="hero-orbit orbit-one" />
        <div className="hero-orbit orbit-two" />
        <div className="hero-copy">
          <div className="hero-label">
            <span className="live-dot" /> {current?.organization.name ?? 'Seu workspace'} está
            pronto para começar
          </div>
          <h2>
            Do primeiro <span>brief</span> ao próximo movimento.
          </h2>
          <p>
            Conecte intenção, evidência e contexto em um único fluxo de inteligência estratégica.
          </p>
          <NavLink className="button button-primary" to="/intelligence">
            Conhecer o fluxo <ArrowRight size={16} />
          </NavLink>
        </div>
        <div className="hero-signal">
          <div className="signal-header">
            <span>MAPA DE INTELIGÊNCIA</span>
            <Activity size={15} />
          </div>
          <div className="signal-lines">
            <i />
            <i />
            <i />
            <i />
          </div>
          <div className="signal-footer">
            <span>Brief</span>
            <span>Research</span>
            <span>Context</span>
            <span>Report</span>
          </div>
        </div>
      </section>

      <section className="section-block">
        <div className="section-heading">
          <div>
            <span className="eyebrow">Fluxo principal</span>
            <h2>Uma linha de raciocínio, quatro movimentos.</h2>
          </div>
          <StatusPill tone="violet">
            <Sparkles size={13} /> Ativo
          </StatusPill>
        </div>
        <div className="surface-card flow-card">
          <FlowTrack />
        </div>
      </section>

      <section className="dashboard-columns">
        <div className="surface-card workspace-card">
          <div className="card-heading">
            <div>
              <span className="eyebrow">Próximo movimento</span>
              <h3>Comece pelo contexto certo.</h3>
            </div>
            <span className="card-index">01</span>
          </div>
          <p className="card-description">
            A inteligência começa quando o desafio de negócio fica claro. Escreva seu primeiro brief
            e a análise usa o perfil da empresa e a memória aprovada.
          </p>
          <div className="brief-preview">
            <div className="preview-line wide" />
            <div className="preview-line" />
            <div className="preview-line short" />
            <span className="preview-cursor" />
          </div>
          <NavLink className="text-link" to="/intelligence">
            Escrever um brief <ArrowRight size={15} />
          </NavLink>
        </div>
        <div className="surface-card status-card">
          <div className="card-heading">
            <div>
              <span className="eyebrow">Status do workspace</span>
              <h3>O que está conectado?</h3>
            </div>
            <Gauge size={19} />
          </div>
          <div className="status-list">
            <StatusRow icon={CheckCircle2} label="Conta e acesso" value="Ativo" tone="green" />
            <StatusRow
              icon={Database}
              label="Memória aprovada"
              value={counts.memory}
              tone="green"
            />
            <StatusRow icon={BrainCircuit} label="Análises feitas" value={counts.briefs} />
            <StatusRow icon={FileText} label="Relatórios salvos" value={counts.reports} />
            <StatusRow icon={Search} label="Achados de pesquisa" value={counts.sources} />
          </div>
          <div className="card-footnote">
            <ShieldCheck size={14} /> Sem dados fictícios: tudo aqui vem do seu workspace
          </div>
        </div>
      </section>
    </div>
  );
}

function StatusRow({
  icon: Icon,
  label,
  value,
  tone = 'neutral',
}: {
  icon: IconComponent;
  label: string;
  value: string;
  tone?: 'neutral' | 'violet' | 'green';
}) {
  return (
    <div className="status-row">
      <span className={`status-row-icon ${tone}`}>
        <Icon size={15} />
      </span>
      <span>{label}</span>
      <strong className={tone}>{value}</strong>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/redefinir-senha" element={<ResetPassword />} />
        <Route
          element={
            <RequireAuth>
              <OrgProvider>
                <RequireOrganization>
                  <AppShell />
                </RequireOrganization>
              </OrgProvider>
            </RequireAuth>
          }
        >
          <Route index element={<Dashboard />} />
          <Route path="intelligence" element={<Intelligence />} />
          <Route path="chat" element={<Chat />} />
          <Route path="research" element={<Research />} />
          <Route path="memory" element={<Memory />} />
          <Route path="reports" element={<Reports />} />
          <Route path="company" element={<Company />} />
          <Route path="company/new" element={<NewCompany />} />
          <Route path="settings" element={<Account />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}
