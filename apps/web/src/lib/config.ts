// Configuração pública do servidor (modo beta, confirmação de e-mail, Google).
import { useQuery } from "@tanstack/react-query";

export type AppConfig = { beta: boolean; emailVerification: boolean; google: boolean };

export const useAppConfig = () =>
  useQuery({
    queryKey: ["config"],
    queryFn: async (): Promise<AppConfig> => {
      const r = await fetch("/api/config", { credentials: "same-origin" });
      if (!r.ok) throw new Error("config");
      return r.json();
    },
    staleTime: Infinity,
  });
