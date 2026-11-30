import { useEffect, useState } from 'react';

import { supabase } from '../lib/supabase';

const cache = new Map<string, { url: string; expires: number }>();

/** Link temporário (1 hora) para a logomarca, que fica num bucket privado. */
function useLogoUrl(path: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(() => {
    const hit = path ? cache.get(path) : undefined;
    return hit && hit.expires > Date.now() ? hit.url : null;
  });

  useEffect(() => {
    if (!supabase || !path) {
      setUrl(null);
      return;
    }
    const hit = cache.get(path);
    if (hit && hit.expires > Date.now()) {
      setUrl(hit.url);
      return;
    }
    let active = true;
    void supabase.storage
      .from('org-logos')
      .createSignedUrl(path, 3600)
      .then(({ data }) => {
        if (!active) return;
        if (data?.signedUrl) {
          cache.set(path, { url: data.signedUrl, expires: Date.now() + 50 * 60 * 1000 });
          setUrl(data.signedUrl);
        } else setUrl(null);
      });
    return () => {
      active = false;
    };
  }, [path]);

  return url;
}

/** Mostra a logomarca da empresa; sem logo (ou se falhar), mostra a inicial do nome. */
export function OrgLogo({ path, name }: { path: string | null | undefined; name: string }) {
  const url = useLogoUrl(path);
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [url]);
  if (url && !broken)
    return <img className="logo-img" src={url} alt="" onError={() => setBroken(true)} />;
  return <>{name.charAt(0).toUpperCase()}</>;
}

/** Marca da empresa para vitrines: a logomarca inteira (sobre Papel) ou, sem logo, o nome em texto. */
export function OrgSignature({ path, name }: { path: string | null | undefined; name: string }) {
  const url = useLogoUrl(path);
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [url]);
  if (url && !broken)
    return (
      <span className="org-signature">
        <img src={url} alt={name} onError={() => setBroken(true)} />
      </span>
    );
  return <span className="org-signature org-signature-text">{name}</span>;
}
