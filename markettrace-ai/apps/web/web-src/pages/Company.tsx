import { useRef, useState, type ChangeEvent } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';

import { Plus } from '../components/icons';
import { OrgLogo } from '../components/OrgLogo';
import { FormMessage, PageIntro } from '../components/ui';
import { LOGO_ACCEPT } from '../lib/files';
import { canEditOrganization } from '../lib/types';
import { CompanyForm } from '../org/CompanyForm';
import { useOrg } from '../org/OrgContext';
import { TeamCard } from '../org/TeamCard';

export function Company() {
  const { current, updateOrganization, setLogo } = useOrg();
  const logoInput = useRef<HTMLInputElement>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoMsg, setLogoMsg] = useState<string | null>(null);
  if (!current) return null;
  const { organization, role } = current;
  const editable = canEditOrganization(role);

  const changeLogo = async (file: File | null) => {
    setLogoBusy(true);
    setLogoMsg(null);
    const result = await setLogo(organization.id, file, organization.logo_path);
    setLogoBusy(false);
    setLogoMsg(result.error);
  };
  const onLogoFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void changeLogo(file);
  };

  return (
    <div className="page-stack">
      <PageIntro
        eyebrow="Empresa"
        title="Uma inteligência feita em conjunto."
        description="Os dados da empresa e as pessoas que têm acesso a este workspace."
        action={
          <NavLink className="button button-quiet" to="/company/new">
            <Plus size={16} /> Nova empresa
          </NavLink>
        }
      />
      <section className="company-grid">
        <div className="surface-card company-card-main">
          <div className="company-profile-mark">
            <OrgLogo path={organization.logo_path} name={organization.name} />
          </div>
          {editable && (
            <div className="logo-actions">
              <input
                ref={logoInput}
                type="file"
                accept={LOGO_ACCEPT}
                hidden
                onChange={onLogoFile}
              />
              <button
                type="button"
                className="link-button"
                disabled={logoBusy}
                onClick={() => logoInput.current?.click()}
              >
                {logoBusy
                  ? 'Enviando…'
                  : organization.logo_path
                    ? 'Trocar logomarca'
                    : 'Enviar logomarca'}
              </button>
              {organization.logo_path && (
                <button
                  type="button"
                  className="link-button danger"
                  disabled={logoBusy}
                  onClick={() => void changeLogo(null)}
                >
                  Remover
                </button>
              )}
              <small className="muted-line">PNG, JPG ou WebP · até 2 MB</small>
            </div>
          )}
          {logoMsg && <FormMessage tone="error">{logoMsg}</FormMessage>}
          <span className="eyebrow">Workspace atual</span>
          <h2>{organization.name}</h2>
          <p>
            {editable
              ? 'Edite os dados da empresa abaixo.'
              : 'Só o Super admin edita estes dados e configura o app.'}
          </p>
          <CompanyForm
            key={organization.id + organization.name}
            initial={{
              name: organization.name,
              segment: organization.segment ?? '',
              website: organization.website ?? '',
              main_goal: organization.main_goal ?? '',
            }}
            readOnly={!editable}
            submitLabel="Salvar alterações"
            onSubmit={(value) => updateOrganization(organization.id, value)}
          />
        </div>
        <TeamCard orgId={organization.id} canManage={editable} />
      </section>
    </div>
  );
}

export function NewCompany() {
  const { createOrganization } = useOrg();
  const navigate = useNavigate();

  return (
    <div className="page-stack">
      <PageIntro
        eyebrow="Empresa"
        title="Cadastre uma nova empresa."
        description="Cada empresa tem os próprios dados, isolados das demais. Você será o dono da nova empresa."
      />
      <section className="surface-card company-card-main">
        <CompanyForm
          submitLabel="Criar empresa"
          onSubmit={async (value) => {
            const result = await createOrganization(value);
            if (!result.error) navigate('/company');
            return result;
          }}
        />
      </section>
    </div>
  );
}
