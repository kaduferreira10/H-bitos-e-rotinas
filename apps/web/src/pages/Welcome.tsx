import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { CURRENT_CONSENT_VERSION } from "@app/shared";
import { api, errorMessage } from "../lib/api";
import { useProfile } from "../components/Layout";
import { useAppConfig } from "../lib/config";
import { BetaBanner, Button, Card, ErrorText, Segmented, Select, TextInput } from "../components/ui";

const detectedTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo";
const ZONES = Array.from(new Set([detectedTz, "America/Sao_Paulo", "America/Manaus", "America/Fortaleza", "America/Recife", "America/Belem", "America/Cuiaba", "America/Rio_Branco", "America/Noronha", "Europe/Lisbon", "UTC"]));

export function Welcome() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const profile = useProfile();
  const [accepted, setAccepted] = useState({ TERMS: false, PRIVACY: false, SENSITIVE_DATA: false });
  const [name, setName] = useState("");
  const [timezone, setTimezone] = useState(detectedTz);
  const [weekStartsOn, setWeekStartsOn] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const all = Object.values(accepted).every(Boolean);

  async function finish() {
    setBusy(true); setError(null);
    try {
      await api.post("/me/consents", { types: ["TERMS", "PRIVACY", "SENSITIVE_DATA"], version: CURRENT_CONSENT_VERSION });
      await api.patch("/me/profile", { displayName: name, timezone, weekStartsOn });
      await api.post("/me/onboarding/complete");
      await qc.invalidateQueries({ queryKey: ["me"] });
      navigate("/", { replace: true });
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  const box = (key: keyof typeof accepted, text: React.ReactNode) => (
    <label className="flex items-start gap-3 text-sm text-stone-700">
      <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-brand-700" checked={accepted[key]} onChange={(e) => setAccepted({ ...accepted, [key]: e.target.checked })} />
      <span>{text}</span>
    </label>
  );

  const config = useAppConfig();
  return (
    <>
    <BetaBanner beta={config.data?.beta} />
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 px-4 py-10">
      <h1 className="text-2xl font-semibold">Boas-vindas!</h1>
      <p className="text-sm text-stone-600">Dois passos rápidos antes de começar.</p>
      <Card className="flex flex-col gap-4">
        <h2 className="font-medium">1. Seus dados</h2>
        {box("TERMS", <>Li e aceito os <Link className="underline" to="/termos" target="_blank">Termos de uso</Link>.</>)}
        {box("PRIVACY", <>Li e aceito a <Link className="underline" to="/privacidade" target="_blank">Política de privacidade</Link>.</>)}
        {box("SENSITIVE_DATA", <>Autorizo o tratamento dos dados sensíveis que eu registrar (humor, impulsos, diário), que são cifrados e usados só para mostrar minha evolução.</>)}
        {profile.data?.missingConsents.length === 0 ? <p className="text-xs text-stone-500">Termos já aceitos anteriormente.</p> : null}
      </Card>
      <Card className="flex flex-col gap-4">
        <h2 className="font-medium">2. Preferências</h2>
        <TextInput label="Como quer ser chamado(a)?" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        <Select label="Fuso horário" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
          {ZONES.map((z) => <option key={z} value={z}>{z.replace("_", " ")}</option>)}
        </Select>
        <Segmented label="A semana começa" value={weekStartsOn} onChange={setWeekStartsOn} options={[{ value: 0, label: "Domingo" }, { value: 1, label: "Segunda" }]} />
      </Card>
      <ErrorText>{error}</ErrorText>
      <Button onClick={finish} disabled={!all && (profile.data?.missingConsents.length ?? 1) > 0} loading={busy}>Começar</Button>
    </div>
    </>
  );
}
