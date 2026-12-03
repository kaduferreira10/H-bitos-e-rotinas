import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "./styles.css";
import { AppLayout, RequireAuth } from "./components/Layout";
import { ForgotPassword, ResetPassword, SignIn, SignUp } from "./pages/Auth";
import { Welcome } from "./pages/Welcome";
import { TodayPage } from "./pages/Today";
import { HabitsPage } from "./pages/Habits";
import { RoutinesPage } from "./pages/Routines";
import { ImpulsesPage } from "./pages/Impulses";
import { MoodPage } from "./pages/Mood";
import { JournalPage } from "./pages/Journal";
import { DashboardPage } from "./pages/Dashboard";
import { AccountPage } from "./pages/Account";
import { Legal } from "./pages/Legal";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: (n, e: any) => n < 2 && !(e?.status >= 400 && e?.status < 500), refetchOnWindowFocus: true } },
});

const router = createBrowserRouter([
  { path: "/entrar", element: <SignIn /> },
  { path: "/criar-conta", element: <SignUp /> },
  { path: "/esqueci-senha", element: <ForgotPassword /> },
  { path: "/redefinir-senha", element: <ResetPassword /> },
  { path: "/termos", element: <Legal kind="terms" /> },
  { path: "/privacidade", element: <Legal kind="privacy" /> },
  {
    element: <RequireAuth />,
    children: [
      { path: "/boas-vindas", element: <Welcome /> },
      {
        element: <AppLayout />,
        children: [
          { path: "/", element: <TodayPage /> },
          { path: "/habitos", element: <HabitsPage /> },
          { path: "/rotinas", element: <RoutinesPage /> },
          { path: "/impulsos", element: <ImpulsesPage /> },
          { path: "/humor", element: <MoodPage /> },
          { path: "/diario", element: <JournalPage /> },
          { path: "/evolucao", element: <DashboardPage /> },
          { path: "/conta", element: <AccountPage /> },
        ],
      },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
