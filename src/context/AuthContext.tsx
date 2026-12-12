import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

type StaffRole = 'admin' | 'super_admin' | 'manager' | 'cashier' | 'inventory_clerk';

interface AdminUser {
  id: string;
  email: string;
  fullName?: string;
  role: StaffRole;
}

export interface PersistenceStatus {
  supabaseClientSession: boolean;
  serverServiceRole: boolean;
  diagnostic: string | null;
}

interface AuthContextType {
  isAdmin: boolean;
  isAuthLoading: boolean;
  adminUser: AdminUser | null;
  persistenceStatus: PersistenceStatus;
  recheckPersistenceStatus: () => Promise<PersistenceStatus>;
  login: (email: string, pass: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  getAuthToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const ADMIN_SESSION_USER_KEY = 'novaluxe_admin_user_session';

const ALLOWED_UI_ROLES = new Set<StaffRole>(['super_admin', 'admin', 'manager', 'cashier', 'inventory_clerk']);

type StaffProfileResult =
  | { ok: true; role: StaffRole; fullName?: string }
  | { ok: false; errorReason?: string };

async function verifySupabaseAdminProfile(userId: string): Promise<StaffProfileResult> {
  if (!isSupabaseConfigured || !supabase || !userId) return { ok: false };
  try {
    const { data, error } = await supabase
      .from('admin_profiles')
      .select('role, full_name, is_active')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      const msg = String(error.message || '');
      if (msg.includes('is_active') || String(error.code || '') === '42703') {
        return {
          ok: false,
          errorReason: 'Database migration 20261120_pos_physical_checkout.sql is required (missing admin_profiles.is_active column).'
        };
      }
      return { ok: false, errorReason: 'Failed to verify active staff status in admin_profiles.' };
    }

    if (!data) {
      return { ok: false, errorReason: 'This account is not registered in public.admin_profiles.' };
    }

    if (data.is_active !== true) {
      return { ok: false, errorReason: 'This staff account has been deactivated.' };
    }

    if (!ALLOWED_UI_ROLES.has(data.role as StaffRole)) {
      return { ok: false, errorReason: 'Assigned staff role is not recognized.' };
    }

    return {
      ok: true,
      role: data.role as StaffRole,
      fullName: typeof data.full_name === 'string' && data.full_name.trim() ? data.full_name.trim() : undefined
    };
  } catch {
    return { ok: false };
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [adminUser, setAdminUser] = useState<AdminUser | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(true);
  const [persistenceStatus, setPersistenceStatus] = useState<PersistenceStatus>({
    supabaseClientSession: false,
    serverServiceRole: false,
    diagnostic: null
  });

  const clearSession = useCallback(() => {
    setAdminUser(null);
    setPersistenceStatus({
      supabaseClientSession: false,
      serverServiceRole: false,
      diagnostic: null
    });
    try {
      sessionStorage.removeItem(ADMIN_SESSION_USER_KEY);
    } catch {}
    try {
      localStorage.removeItem('novaluxe_orders_v1');
    } catch {}
  }, []);

  const evaluatePersistenceCapabilities = useCallback(async (overrideDiagnostic?: string | null): Promise<PersistenceStatus> => {
    let supabaseClientSession = false;
    let serverServiceRole = false;
    let diagnostic: string | null = overrideDiagnostic || null;

    if (isSupabaseConfigured && supabase) {
      try {
        const { data } = await supabase.auth.getSession();
        if (data.session?.user?.id) {
          const profile = await verifySupabaseAdminProfile(data.session.user.id);
          if (profile.ok) {
            supabaseClientSession = true;
          } else if (!diagnostic) {
            diagnostic =
              profile.errorReason ||
              `Supabase Auth signed in, but User UUID (${data.session.user.id}) is not an active staff profile in public.admin_profiles.`;
          }
        }
      } catch {
        // Ignore check failure
      }
    }

    if (!supabaseClientSession && !diagnostic) {
      diagnostic =
        'Remote writes require a Supabase Auth admin user listed in public.admin_profiles with an active staff status.';
    } else if (supabaseClientSession) {
      diagnostic = null;
    }

    const nextStatus: PersistenceStatus = {
      supabaseClientSession,
      serverServiceRole: false,
      diagnostic
    };
    setPersistenceStatus(nextStatus);
    return nextStatus;
  }, []);

  // Check and verify existing Supabase Auth session on mount before granting any admin UI access
  useEffect(() => {
    let isMounted = true;

    async function verifyExistingSession() {
      try {
        // Check Supabase Auth session strictly requiring an authorized active admin_profiles record
        if (isSupabaseConfigured && supabase) {
          try {
            const { data } = await supabase.auth.getSession();
            if (data.session?.user && isMounted) {
              const profile = await verifySupabaseAdminProfile(data.session.user.id);
              if (profile.ok && isMounted) {
                const verifiedUser: AdminUser = {
                  id: data.session.user.id,
                  email: data.session.user.email || 'administrator',
                  fullName:
                    profile.fullName ||
                    data.session.user.user_metadata?.full_name ||
                    data.session.user.email ||
                    'Store Staff',
                  role: profile.role
                };
                setAdminUser(verifiedUser);
                await evaluatePersistenceCapabilities();
                return;
              }
              // Clear unprivileged or deactivated Supabase session
              await supabase.auth.signOut().catch(() => {});
            }
          } catch {
            // Verification failed
          }
        }

        if (isMounted) {
          clearSession();
        }
      } finally {
        if (isMounted) {
          setIsAuthLoading(false);
        }
      }
    }

    verifyExistingSession();

    // Listen to Supabase auth state changes if configured
    if (isSupabaseConfigured && supabase) {
      const {
        data: { subscription }
      } = supabase.auth.onAuthStateChange(async (_event, session) => {
        if (!isMounted) return;
        if (session?.user) {
          const profile = await verifySupabaseAdminProfile(session.user.id);
          if (!isMounted) return;
          if (profile.ok) {
            const user: AdminUser = {
              id: session.user.id,
              email: session.user.email || 'administrator',
              fullName:
                profile.fullName ||
                session.user.user_metadata?.full_name ||
                session.user.email ||
                'Store Staff',
              role: profile.role
            };
            setAdminUser(user);
            evaluatePersistenceCapabilities().catch(() => {});
          } else {
            await supabase?.auth.signOut().catch(() => {});
            if (isMounted) {
              clearSession();
            }
          }
        } else if (isMounted) {
          clearSession();
        }
      });

      return () => {
        isMounted = false;
        subscription.unsubscribe();
      };
    }

    return () => {
      isMounted = false;
    };
  }, [clearSession, evaluatePersistenceCapabilities]);

  const login = async (emailInput: string, pass: string): Promise<{ success: boolean; error?: string }> => {
    const trimmed = emailInput.trim();
    if (!trimmed || !pass) {
      return { success: false, error: 'Please enter both email and password.' };
    }

    if (!isSupabaseConfigured || !supabase) {
      return {
        success: false,
        error: 'Supabase authentication is not configured. Please check environment settings.'
      };
    }

    if (!trimmed.includes('@')) {
      return {
        success: false,
        error: 'Please enter your registered staff email address.'
      };
    }

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: trimmed,
        password: pass
      });

      if (error || !data?.user) {
        clearSession();
        return {
          success: false,
          error: error?.message || 'Invalid staff credentials.'
        };
      }

      const profile = await verifySupabaseAdminProfile(data.user.id);
      if (!profile.ok) {
        await supabase.auth.signOut().catch(() => {});
        clearSession();
        return {
          success: false,
          error:
            profile.errorReason ||
            'This account does not have active NOVALUXE staff privileges in admin_profiles.'
        };
      }

      const user: AdminUser = {
        id: data.user.id,
        email: data.user.email || trimmed,
        fullName:
          profile.fullName ||
          data.user.user_metadata?.full_name ||
          data.user.email ||
          trimmed,
        role: profile.role
      };
      setAdminUser(user);
      await evaluatePersistenceCapabilities();
      return { success: true };
    } catch (err: any) {
      await supabase.auth.signOut().catch(() => {});
      clearSession();
      return {
        success: false,
        error: err?.message || 'Unable to connect to Supabase authentication. Please try again.'
      };
    }
  };

  const logout = async () => {
    clearSession();
    if (isSupabaseConfigured && supabase) {
      try {
        await supabase.auth.signOut();
      } catch {}
    }
  };

  const getAuthToken = useCallback(async (): Promise<string | null> => {
    // Strictly require individual Supabase Auth JWT, refreshing automatically if near expiry
    if (isSupabaseConfigured && supabase) {
      try {
        const { data } = await supabase.auth.getSession();
        const session = data.session;
        const nowSec = Math.floor(Date.now() / 1000);
        const needsRefresh =
          !session?.access_token ||
          (typeof session.expires_at === 'number' && session.expires_at <= nowSec + 90);

        if (needsRefresh) {
          const { data: refreshed, error } = await supabase.auth.refreshSession();
          if (!error && refreshed.session?.access_token) {
            return refreshed.session.access_token;
          }
          if (session?.access_token && typeof session.expires_at === 'number' && session.expires_at > nowSec + 5) {
            return session.access_token;
          }
          return null;
        }
        return session.access_token;
      } catch {}
    }

    return null;
  }, []);

  return (
    <AuthContext.Provider
      value={{
        isAdmin: Boolean(adminUser),
        isAuthLoading,
        adminUser,
        persistenceStatus,
        recheckPersistenceStatus: () => evaluatePersistenceCapabilities(),
        login,
        logout,
        getAuthToken
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
