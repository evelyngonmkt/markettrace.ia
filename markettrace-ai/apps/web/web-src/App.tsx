import { useEffect, useState } from 'react';
import { NavLink, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';

import {
  ArrowRight,
  BrainCircuit,
  Building2,
  ChevronDown,
  ChevronRight,
  Database,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  Search,
  Settings2,
  X,
} from './components/icons';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { RequireAuth, RequireOrganization } from './auth/Gates';
import { Login } from './auth/Login';
import { ResetPassword } from './auth/ResetPassword';
import { OrgLogo } from './components/OrgLogo';
import { ThemeToggle } from './components/ThemeToggle';
import { HeroScene } from './components/HeroScene';
import { OrgSignature } from './components/OrgLogo';
import { Brand } from './components/ui';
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
        {current && <span className="environment-chip">{roleLabels[current.role]}</span>}
        <ThemeToggle />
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
  const name = current?.organization.name ?? 'sua empresa';
  const modules: { to: string; icon: IconComponent; title: string; text: string; meta?: string }[] =
    [
      {
        to: '/intelligence',
        icon: BrainCircuit,
        title: 'Inteligência',
        text: 'Descreva um desafio e receba uma análise estruturada, com métodos como PDCA e 5W2H.',
        meta: `${counts.briefs} análises`,
      },
      {
        to: '/chat',
        icon: MessageSquare,
        title: 'Conversa',
        text: 'Converse com a IA sobre estratégia, ideias de conteúdo e os documentos da empresa.',
      },
      {
        to: '/research',
        icon: Search,
        title: 'Pesquisa de mercado',
        text: 'Registre fontes por link e peça à IA para analisar o que elas dizem.',
        meta: `${counts.sources} fontes`,
      },
      {
        to: '/memory',
        icon: Database,
        title: 'Memória empresarial',
        text: 'Guarde o que a IA deve saber sobre a marca e anexe manuais e projetos.',
        meta: `${counts.memory} itens aprovados`,
      },
      {
        to: '/reports',
        icon: FileText,
        title: 'Relatórios',
        text: 'Salve análises, importe documentos e mantenha tudo em um só lugar.',
        meta: `${counts.reports} relatórios`,
      },
      {
        to: '/company',
        icon: Building2,
        title: 'Empresa e equipe',
        text: 'Perfil, logomarca e quem tem acesso ao workspace.',
      },
    ];
  return (
    <div className="page-stack">
      <HeroScene>
        <h1>Transforme sinais em decisões sólidas.</h1>
        <p>
          A MarketTrace AI usa o perfil da empresa, a memória, as fontes e os documentos para
          analisar, orientar e responder, sem inventar dados.
        </p>
        <div className="home-actions">
          <NavLink className="button button-signal" to="/intelligence">
            Gerar análise <ArrowRight size={16} />
          </NavLink>
          <NavLink className="button button-ghost" to="/chat">
            Conversar com a IA
          </NavLink>
        </div>
        <div className="hero-org">
          <span>Workspace</span>
          <OrgSignature path={current?.organization.logo_path} name={name} />
        </div>
      </HeroScene>
      <section className="module-grid" aria-label="Áreas do workspace">
        {modules.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink className="module-card" to={item.to} key={item.to}>
              <span className="module-icon">
                <Icon size={18} strokeWidth={1.8} />
              </span>
              <strong>{item.title}</strong>
              <p>{item.text}</p>
              {item.meta && <small>{item.meta}</small>}
            </NavLink>
          );
        })}
      </section>
      <p className="muted-line">Tudo aqui vem do seu workspace: nenhuma métrica é inventada.</p>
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
