import { useEffect } from "react";
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, BookOpen, CalendarCheck, CircleUser, Flame, ListChecks, Repeat, Smile } from "lucide-react";
import type { ProfileDTO } from "@app/shared";
import { api } from "../lib/api";
import { useSession } from "../lib/auth";
import { useAppConfig } from "../lib/config";
import { BetaBanner, Spinner, cx } from "./ui";

const NAV = [
  { to: "/", label: "Hoje", icon: CalendarCheck },
  { to: "/habitos", label: "Hábitos", icon: ListChecks },
  { to: "/rotinas", label: "Rotinas", icon: Repeat },
  { to: "/impulsos", label: "Impulsos", icon: Flame },
  { to: "/humor", label: "Humor", icon: Smile },
  { to: "/diario", label: "Diário", icon: BookOpen },
  { to: "/evolucao", label: "Evolução", icon: BarChart3 },
  { to: "/conta", label: "Conta", icon: CircleUser },
];

export const useProfile = () => useQuery({ queryKey: ["me"], queryFn: () => api.get<ProfileDTO>("/me"), staleTime: 60_000 });

/** Exige sessão e aceite dos termos; senão, leva ao login ou às boas-vindas. */
export function RequireAuth() {
  const session = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const profile = useQuery({ queryKey: ["me"], queryFn: () => api.get<ProfileDTO>("/me"), enabled: !!session.data, staleTime: 60_000 });

  useEffect(() => {
    const out = () => { qc.clear(); navigate("/entrar", { replace: true }); };
    const consent = () => { qc.invalidateQueries({ queryKey: ["me"] }); navigate("/boas-vindas", { replace: true }); };
    window.addEventListener("app:unauthenticated", out);
    window.addEventListener("app:consent-required", consent);
    return () => { window.removeEventListener("app:unauthenticated", out); window.removeEventListener("app:consent-required", consent); };
  }, [navigate, qc]);

  if (session.isPending) return <Spinner />;
  if (!session.data) return <Navigate to="/entrar" replace state={{ from: location.pathname }} />;
  if (profile.isPending) return <Spinner />;
  const needsWelcome = profile.data && (profile.data.missingConsents.length > 0 || !profile.data.onboardingCompleted);
  if (needsWelcome && location.pathname !== "/boas-vindas") return <Navigate to="/boas-vindas" replace />;
  return <Outlet />;
}

export function AppLayout() {
  const config = useAppConfig();
  return (
    <>
    <BetaBanner beta={config.data?.beta} />
    <div className="mx-auto flex min-h-dvh max-w-5xl">
      <nav aria-label="Principal" className="sticky top-0 hidden h-dvh w-52 shrink-0 flex-col gap-1 border-r border-stone-200 px-3 py-6 md:flex">
        <div className="mb-6 flex items-center gap-2 px-3 text-lg font-semibold"><img src="/icon.svg" alt="" className="size-7" /> app</div>
        {NAV.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === "/"}
            className={({ isActive }) => cx("flex items-center gap-3 rounded-xl px-3 py-2 text-sm", isActive ? "bg-brand-50 font-medium text-brand-700" : "text-stone-600 hover:bg-stone-100")}>
            <Icon className="size-4" aria-hidden /> {label}
          </NavLink>
        ))}
      </nav>
      <main className="min-w-0 flex-1 px-4 pt-6 pb-28 md:px-8 md:pb-10">
        <Outlet />
      </main>
      <nav aria-label="Principal" className="fixed inset-x-0 bottom-0 z-10 border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <div className="flex overflow-x-auto">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === "/"}
              className={({ isActive }) => cx("flex min-w-[4.5rem] flex-1 flex-col items-center gap-0.5 py-2 text-[11px]", isActive ? "font-medium text-brand-700" : "text-stone-500")}>
              <Icon className="size-5" aria-hidden /> {label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
    </>
  );
}
