"use client";

import React, { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { PublicHeader } from '@/reusable/layout/PublicHeader';
import { ProfileSidebar } from '../components/ProfileSidebar';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { useOptionalTransition, useTransitionReady } from '@/reusable/providers/TransitionProvider';
import { useAuth } from '@/features/auth/providers/AuthProvider';
import { EditingGuardProvider, useEditingGuard } from '@/reusable/ui/EditableSection';
import { withReturnTo } from '@/lib/auth/returnTo';
import { PersonalInfoData } from '../schemas/profile.schema';
import { getProfileAction } from '@/actions/profileActions';

export interface ProfileContextValue {
  profile: PersonalInfoData | null;
  setProfile: React.Dispatch<React.SetStateAction<PersonalInfoData | null>>;
  loadProfile: () => Promise<PersonalInfoData | null>;
  isLoadingProfile: boolean;
}

export const ProfileContext = React.createContext<ProfileContextValue | null>(null);

export function useProfileContext() {
  return React.useContext(ProfileContext);
}

/** The sidebar, with every way out of a section going through the unsaved-changes guard. */
function GuardedProfileSidebar(props: React.ComponentProps<typeof ProfileSidebar>) {
  const guard = useEditingGuard();
  return (
    <ProfileSidebar
      {...props}
      onNavigate={(href) => guard(() => props.onNavigate(href))}
      onLogoutClick={() => guard(props.onLogoutClick)}
    />
  );
}

/** The mobile "Sair da conta" button, behind the same guard as the sidebar's. */
function GuardedLogoutButton({ onLogoutClick }: { onLogoutClick: () => void }) {
  const guard = useEditingGuard();
  return (
    <Button onClick={() => guard(onLogoutClick)} variant="destructive">
      Sair da conta
    </Button>
  );
}

/**
 * The frame every `/perfil/*` section renders in (`perfil/layout.tsx`): header,
 * title, sidebar, logout, the unsaved-changes guard, and the signed-in /
 * complete-profile checks (profile-routes-and-order-payment D1). A layout
 * persists across section navigations, so this doesn't remount between them.
 */
export function ProfileShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const transition = useOptionalTransition();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user, logout, isAuthenticated, isLoading, refreshUser } = useAuth();
  useTransitionReady(!isLoading);

  const navigateTo = React.useCallback(
    (href: string) => {
      if (transition) {
        void transition.navigate(href);
      } else {
        router.push(href);
      }
    },
    [transition, router],
  );
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [profile, setProfile] = useState<PersonalInfoData | null>(null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(false);
  const profileRef = React.useRef<PersonalInfoData | null>(null);
  const loadingPromiseRef = React.useRef<Promise<PersonalInfoData | null> | null>(null);

  const loadProfile = React.useCallback(async () => {
    if (profileRef.current) return profileRef.current;
    if (loadingPromiseRef.current) return loadingPromiseRef.current;

    setIsLoadingProfile(true);
    const promise = (async () => {
      try {
        const res = await getProfileAction();
        if ('data' in res) {
          const loaded: PersonalInfoData = {
            firstName: res.data.firstName ?? '',
            lastName: res.data.lastName ?? '',
            cpf: res.data.cpf ?? '',
            phone: res.data.phone ?? '',
            email: res.data.email ?? '',
          };
          profileRef.current = loaded;
          setProfile(loaded);
          return loaded;
        }
        return null;
      } finally {
        setIsLoadingProfile(false);
        loadingPromiseRef.current = null;
      }
    })();
    loadingPromiseRef.current = promise;
    return promise;
  }, []);

  const handleSetProfile = React.useCallback((p: React.SetStateAction<PersonalInfoData | null>) => {
    setProfile((prev) => {
      const next = typeof p === 'function' ? (p as (prev: PersonalInfoData | null) => PersonalInfoData | null)(prev) : p;
      profileRef.current = next;
      return next;
    });
  }, []);

  const contextValue = React.useMemo<ProfileContextValue>(
    () => ({
      profile,
      setProfile: handleSetProfile,
      loadProfile,
      isLoadingProfile,
    }),
    [profile, handleSetProfile, loadProfile, isLoadingProfile],
  );

  // Both redirects bring the buyer back to the section they asked for.
  const query = searchParams.toString();
  const here = query ? `${pathname}?${query}` : pathname;

  // The in-memory flag can be stale (the profile completed in another tab), and
  // the proxy sends a complete profile straight back from /completar-perfil:
  // re-read the session once before redirecting, or the two would bounce.
  const [hasRecheckedProfile, setHasRecheckedProfile] = useState(false);
  const recheckStarted = React.useRef(false);
  React.useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      navigateTo(withReturnTo('/login', here));
    } else if (user && user.isProfileComplete === false) {
      if (hasRecheckedProfile) {
        navigateTo(withReturnTo('/completar-perfil', here));
      } else if (!recheckStarted.current) {
        recheckStarted.current = true;
        void refreshUser().finally(() => setHasRecheckedProfile(true));
      }
    }
  }, [isAuthenticated, isLoading, user, navigateTo, refreshUser, hasRecheckedProfile, here]);

  const handleLogoutConfirm = async () => {
    setLogoutModalOpen(false);
    await logout();
    // Full reload on purpose: the server-rendered header and cached pages must drop the signed-in session.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = '/';
  };

  if (isLoading || !isAuthenticated) {
    return (
      <main className="flex flex-col min-h-screen">
        <PublicHeader animateIntro={false} />
        <div className="flex-1 flex items-center justify-center">
          <Typography variant="body" color="dark-bg">Carregando...</Typography>
        </div>
      </main>
    );
  }

  return (
    <EditingGuardProvider>
      <ProfileContext.Provider value={contextValue}>
        <main className="flex flex-col">
          <PublicHeader animateIntro={false} />

          <div className="flex-1 flex flex-col w-full">
            <div className="w-full pt-[20vh] pb-3 lg:pb-12 flex flex-col items-center justify-center gap-8 px-6">
              <Typography variant="h1" className="tracking-widest">
                Meu Perfil
              </Typography>
            </div>

            <div className="flex flex-col lg:flex-row lg:border-t border-black/10">
              <GuardedProfileSidebar
                firstName={user?.firstName ?? ''}
                onNavigate={navigateTo}
                onLogoutClick={() => setLogoutModalOpen(true)}
                authProvider={user?.authProvider}
              />

              <div className="w-full px-6 lg:px-12 py-12 flex flex-col lg:flex-row items-start gap-10 overflow-y-auto">
                {children}
              </div>
            </div>
            <div className="block lg:hidden flex flex-col justify-center lg:justify-start px-page-margin py-3">
              <GuardedLogoutButton onLogoutClick={() => setLogoutModalOpen(true)} />
            </div>
          </div>

          <FeedbackModal
            isOpen={logoutModalOpen}
            onClose={() => setLogoutModalOpen(false)}
            title="Quer mesmo sair da sua conta?"
            message=""
            confirmText="Sair da Conta"
            cancelText="Cancelar"
            onConfirm={handleLogoutConfirm}
            onCancel={() => setLogoutModalOpen(false)}
          />
        </main>
      </ProfileContext.Provider>
    </EditingGuardProvider>
  );
}
