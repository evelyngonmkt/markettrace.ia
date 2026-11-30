import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';

import { pickDisplayName } from '../lib/files';
import { friendlyError } from '../lib/messages';
import { supabase } from '../lib/supabase';

type Result = { error: string | null };

type AuthValue = {
  user: User | null;
  session: Session | null;
  loading: boolean;
  /** Nome para exibir no app (perfil → cadastro → e-mail). */
  displayName: string;
  /** Recarrega o nome do perfil depois de salvar na página Conta. */
  reloadProfile: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<Result>;
  signUp: (
    email: string,
    password: string,
    fullName: string,
  ) => Promise<Result & { needsConfirmation: boolean }>;
  signOut: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<Result>;
  updatePassword: (password: string) => Promise<Result>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [profileName, setProfileName] = useState<string | null>(null);
  const userId = session?.user.id ?? null;

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setLoading(false);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const reloadProfile = useCallback(async () => {
    if (!supabase || !userId) {
      setProfileName(null);
      return;
    }
    const { data } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('id', userId)
      .maybeSingle();
    setProfileName((data as { full_name: string | null } | null)?.full_name?.trim() || null);
  }, [userId]);

  useEffect(() => {
    void reloadProfile();
  }, [reloadProfile]);

  const signIn = useCallback(async (email: string, password: string): Promise<Result> => {
    if (!supabase) return { error: 'O acesso ainda não foi configurado.' };
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    return { error: error ? friendlyError(error) : null };
  }, []);

  const signUp = useCallback(async (email: string, password: string, fullName: string) => {
    if (!supabase)
      return { error: 'O acesso ainda não foi configurado.', needsConfirmation: false };
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { full_name: fullName.trim() },
        emailRedirectTo: window.location.origin,
      },
    });
    if (error) return { error: friendlyError(error), needsConfirmation: false };
    return { error: null, needsConfirmation: !data.session };
  }, []);

  const signOut = useCallback(async () => {
    if (supabase) await supabase.auth.signOut();
  }, []);

  const sendPasswordReset = useCallback(async (email: string): Promise<Result> => {
    if (!supabase) return { error: 'O acesso ainda não foi configurado.' };
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/redefinir-senha`,
    });
    return { error: error ? friendlyError(error) : null };
  }, []);

  const updatePassword = useCallback(async (password: string): Promise<Result> => {
    if (!supabase) return { error: 'O acesso ainda não foi configurado.' };
    const { error } = await supabase.auth.updateUser({ password });
    return { error: error ? friendlyError(error) : null };
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      user: session?.user ?? null,
      session,
      loading,
      displayName: pickDisplayName({
        profileName,
        metaName: (session?.user.user_metadata as { full_name?: string } | undefined)?.full_name,
        email: session?.user.email,
      }),
      reloadProfile,
      signIn,
      signUp,
      signOut,
      sendPasswordReset,
      updatePassword,
    }),
    [
      session,
      loading,
      profileName,
      reloadProfile,
      signIn,
      signUp,
      signOut,
      sendPasswordReset,
      updatePassword,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth precisa estar dentro de <AuthProvider>');
  return ctx;
}
