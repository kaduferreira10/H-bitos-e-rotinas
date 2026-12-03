import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, LogOut } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { authClient, signOut, useSession } from "../lib/auth";
import { useProfile } from "../components/Layout";
import { Button, Card, ErrorText, PageHeader, Segmented, Select, Spinner, TextInput } from "../components/ui";

const ZONES = ["America/Sao_Paulo", "America/Manaus", "America/Fortaleza", "America/Recife", "America/Belem", "America/Cuiaba", "America/Rio_Branco", "America/Noronha", "Europe/Lisbon", "UTC"];

export function AccountPage() {
  const session = useSession();
  const profile = useProfile();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState("");
  const [timezone, setTimezone] = useState("America/Sao_Paulo");
  const [weekStartsOn, setWeekStartsOn] = useState(1);
  const [dayBoundaryHour, setBoundary] = useState(0);
  useEffect(() => {
    if (!profile.data) return;
    setDisplayName(profile.data.displayName ?? ""); setTimezone(profile.data.timezone);
    setWeekStartsOn(profile.data.weekStartsOn); setBoundary(profile.data.dayBoundaryHour);
  }, [profile.data]);

  const saveProfile = useMutation({
    mutationFn: () => api.patch("/me/profile", { displayName, timezone, weekStartsOn, dayBoundaryHour }),
    onSuccess: () => qc.invalidateQueries(),
  });
  const leave = async (all: boolean) => {
    if (all) await authClient.revokeSessions();
    await signOut();
    qc.clear();
    navigate("/entrar", { replace: true });
  };

  if (profile.isPending) return <Spinner />;
  const zones = Array.from(new Set([timezone, ...ZONES]));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Conta" subtitle={session.data?.user.email} />
      <Card>
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); saveProfile.mutate(); }} className="flex flex-col gap-4">
          <h2 className="font-semibold">Preferências</h2>
          <TextInput label="Nome de exibição" maxLength={80} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          <Select label="Fuso horário" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
            {zones.map((z) => <option key={z} value={z}>{z.replace("_", " ")}</option>)}
          </Select>
          <Segmented label="A semana começa" value={weekStartsOn} onChange={setWeekStartsOn} options={[{ value: 0, label: "Domingo" }, { value: 1, label: "Segunda" }]} />
          <Select label="O dia vira às" value={dayBoundaryHour} onChange={(e) => setBoundary(Number(e.target.value))}>
            {[0, 1, 2, 3, 4, 5, 6].map((h) => <option key={h} value={h}>{h === 0 ? "meia-noite" : `${h}h da manhã`}</option>)}
          </Select>
          <ErrorText>{saveProfile.isError ? errorMessage(saveProfile.error) : null}</ErrorText>
          <Button type="submit" loading={saveProfile.isPending}>{saveProfile.isSuccess ? "Salvo" : "Salvar"}</Button>
        </form>
      </Card>
      <ChangePassword />
      <Card className="flex flex-col gap-3">
        <h2 className="font-semibold">Seus dados (LGPD)</h2>
        <p className="text-sm text-stone-600">Baixe uma cópia completa de tudo o que você registrou, já decifrada, em formato JSON.</p>
        <a href="/api/me/export" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 text-sm font-medium hover:bg-stone-100">
          <Download className="size-4" /> Exportar meus dados
        </a>
      </Card>
      <Card className="flex flex-col gap-3">
        <h2 className="font-semibold">Sessões</h2>
        <Button variant="secondary" onClick={() => leave(false)}><LogOut className="size-4" /> Sair</Button>
        <Button variant="secondary" onClick={() => leave(true)}>Sair de todos os dispositivos</Button>
      </Card>
      <DeleteAccount />
    </div>
  );
}

function ChangePassword() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: true });
    setBusy(false);
    setMsg(error ? { ok: false, text: "Não foi possível trocar a senha. Confira a senha atual." } : { ok: true, text: "Senha alterada. Os outros dispositivos foram desconectados." });
    if (!error) { setCurrent(""); setNext(""); }
  }
  return (
    <Card>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <h2 className="font-semibold">Trocar senha</h2>
        <TextInput label="Senha atual" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
        <TextInput label="Nova senha" type="password" autoComplete="new-password" required minLength={10} maxLength={128} value={next} onChange={(e) => setNext(e.target.value)} />
        {msg ? <p className={`text-sm ${msg.ok ? "text-green-800" : "text-red-700"}`} role="status">{msg.text}</p> : null}
        <Button type="submit" variant="secondary" loading={busy}>Trocar senha</Button>
      </form>
    </Card>
  );
}

function DeleteAccount() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error } = await authClient.deleteUser({ password });
    setBusy(false);
    if (error) return setError("Não foi possível excluir. Confira a senha.");
    qc.clear();
    navigate("/entrar", { replace: true });
  }
  return (
    <Card className="border-red-200">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <h2 className="font-semibold text-red-800">Excluir conta</h2>
        <p className="text-sm text-stone-600">Apaga sua conta e todos os seus registros na hora. Cópias de segurança são mantidas por até 7 dias e, se forem restauradas, a exclusão é aplicada de novo. Exporte seus dados antes, se quiser guardá-los.</p>
        <TextInput label="Senha" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <TextInput label='Digite "EXCLUIR" para confirmar' value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
        <ErrorText>{error}</ErrorText>
        <Button type="submit" variant="danger" disabled={confirmText !== "EXCLUIR"} loading={busy}>Excluir minha conta</Button>
      </form>
    </Card>
  );
}
