import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { authClient, signIn, signUp } from "../lib/auth";
import { useAppConfig } from "../lib/config";
import { BetaBanner, Button, Card, ErrorText, TextInput } from "../components/ui";

const GOOGLE = import.meta.env.VITE_GOOGLE_ENABLED === "true";

function Shell({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  const config = useAppConfig();
  return (
    <>
    <BetaBanner beta={config.data?.beta} />
    <div className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-2">
          <img src="/icon.svg" alt="" className="size-12" />
          <h1 className="text-xl font-semibold">{title}</h1>
        </div>
        <Card className="p-6">{children}</Card>
        {footer ? <div className="mt-4 text-center text-sm text-stone-600">{footer}</div> : null}
      </div>
    </div>
    </>
  );
}

const messageFor = (status?: number, msg?: string) =>
  status === 403 ? "Confirme seu e-mail antes de entrar. Enviamos um link para você."
    : status === 401 ? "E-mail ou senha incorretos."
    : status === 429 ? "Muitas tentativas. Aguarde um minuto."
    : msg ?? "Não foi possível continuar. Tente de novo.";

export function SignIn() {
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [unverified, setUnverified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error } = await signIn.email({ email, password });
    setBusy(false);
    if (error) { setUnverified(error.status === 403); return setError(messageFor(error.status, error.message)); }
    navigate(from, { replace: true });
  }

  return (
    <Shell title="Entrar" footer={<>Ainda não tem conta? <Link className="font-medium text-brand-700" to="/criar-conta">Criar conta</Link></>}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextInput label="E-mail" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <TextInput label="Senha" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <ErrorText>{error}</ErrorText>
        {unverified ? (
          <Button type="button" variant="secondary" disabled={resent}
            onClick={async () => { await authClient.sendVerificationEmail({ email, callbackURL: "/" }); setResent(true); }}>
            {resent ? "Link reenviado" : "Reenviar link de confirmação"}
          </Button>
        ) : null}
        <Button type="submit" loading={busy}>Entrar</Button>
        {GOOGLE ? <Button type="button" variant="secondary" onClick={() => signIn.social({ provider: "google", callbackURL: "/" })}>Entrar com Google</Button> : null}
        <Link to="/esqueci-senha" className="text-center text-sm text-stone-600 hover:text-stone-900">Esqueci minha senha</Link>
      </form>
    </Shell>
  );
}

export function SignUp() {
  const navigate = useNavigate();
  const config = useAppConfig();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password.length < 10) return setError("A senha precisa ter pelo menos 10 caracteres.");
    setBusy(true); setError(null);
    const { error } = await signUp.email({ name, email, password, callbackURL: "/" });
    setBusy(false);
    if (error) {
      if (error.code === "BETA_INVITE_ONLY") return setError("Durante o beta, o cadastro é só para convidados. Peça um convite a quem te indicou o app.");
      return setError(error.status === 422 || error.code === "USER_ALREADY_EXISTS" ? "Não foi possível criar a conta com esse e-mail." : messageFor(error.status, error.message));
    }
    // sem confirmação de e-mail (beta sem provedor), o cadastro já abre a sessão
    if (config.data && !config.data.emailVerification) return navigate("/", { replace: true });
    setSent(true);
  }

  if (sent)
    return (
      <Shell title="Confirme seu e-mail" footer={<Link className="font-medium text-brand-700" to="/entrar">Voltar para entrar</Link>}>
        <p className="text-sm text-stone-700">Enviamos um link de confirmação para <strong>{email}</strong>. Abra o link para ativar sua conta.</p>
      </Shell>
    );

  return (
    <Shell title="Criar conta" footer={<>Já tem conta? <Link className="font-medium text-brand-700" to="/entrar">Entrar</Link></>}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextInput label="Como quer ser chamado(a)?" autoComplete="name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        <TextInput label="E-mail" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <TextInput label="Senha" type="password" autoComplete="new-password" required minLength={10} maxLength={128} hint="Mínimo de 10 caracteres." value={password} onChange={(e) => setPassword(e.target.value)} />
        <ErrorText>{error}</ErrorText>
        <Button type="submit" loading={busy}>Criar conta</Button>
        <p className="text-xs text-stone-500">Ao continuar, você vai ler e aceitar os <Link className="underline" to="/termos">Termos</Link> e a <Link className="underline" to="/privacidade">Política de Privacidade</Link> no primeiro acesso.</p>
      </form>
    </Shell>
  );
}

export function ForgotPassword() {
  const config = useAppConfig();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    await authClient.requestPasswordReset({ email, redirectTo: "/redefinir-senha" });
    setBusy(false); setDone(true); // mesma resposta exista ou não a conta
  }
  return (
    <Shell title="Recuperar senha" footer={<Link className="font-medium text-brand-700" to="/entrar">Voltar para entrar</Link>}>
      {done && config.data && !config.data.emailVerification ? (
        <p className="text-sm text-stone-700">Pedido registrado. Durante o beta o app ainda não envia e-mails: avise quem te convidou, e a pessoa te repassa o link para criar a nova senha.</p>
      ) : done ? <p className="text-sm text-stone-700">Se existir uma conta com esse e-mail, você vai receber um link para criar uma nova senha.</p> : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <TextInput label="E-mail" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" loading={busy}>Enviar link</Button>
        </form>
      )}
    </Shell>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get("token");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(params.get("error") ? "Link inválido ou expirado." : null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!token) return setError("Link inválido ou expirado.");
    setBusy(true);
    const { error } = await authClient.resetPassword({ newPassword: password, token });
    setBusy(false);
    if (error) return setError("Link inválido ou expirado. Peça um novo.");
    navigate("/entrar", { replace: true });
  }
  return (
    <Shell title="Nova senha">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextInput label="Nova senha" type="password" autoComplete="new-password" required minLength={10} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
        <ErrorText>{error}</ErrorText>
        <Button type="submit" loading={busy}>Salvar nova senha</Button>
      </form>
    </Shell>
  );
}
