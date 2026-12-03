import { useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Flame, Minus, Plus, SkipForward } from "lucide-react";
import type { TodayHabitDTO, TodayRoutineDTO } from "@app/shared";
import { api, errorMessage } from "../lib/api";
import { MOOD_FACES, MOOD_LABELS, TIME_OF_DAY_LABELS, formatLongDate, plural } from "../lib/format";
import { useProfile } from "../components/Layout";
import { Card, Empty, ErrorText, PageHeader, Spinner, cx } from "../components/ui";

interface TodayData { date: string; habits: TodayHabitDTO[]; routines: TodayRoutineDTO[] }

export function TodayPage() {
  const profile = useProfile();
  const today = useQuery({ queryKey: ["today"], queryFn: () => api.get<TodayData>("/today") });
  if (today.isPending) return <Spinner />;
  if (today.isError) return <ErrorText>{errorMessage(today.error)}</ErrorText>;
  const { date, habits, routines } = today.data;
  const due = habits.filter((h) => h.dueToday);
  const done = due.filter((h) => h.log?.status === "DONE" || (h.type === "QUANTITY" && (h.log?.value ?? 0) >= (h.targetValue ?? Infinity))).length;
  const name = profile.data?.displayName;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={name ? `Olá, ${name}` : "Hoje"} subtitle={formatLongDate(date)} />
      <QuickMood />
      <section aria-labelledby="h-habitos" className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between">
          <h2 id="h-habitos" className="text-lg font-semibold">Hábitos</h2>
          {due.length ? <span className="text-sm text-stone-500">{done} de {due.length} feitos</span> : null}
        </div>
        {habits.length === 0 ? (
          <Empty title="Nenhum hábito ainda"><Link to="/habitos" className="font-medium text-brand-700">Criar o primeiro hábito</Link></Empty>
        ) : (
          <ul className="flex flex-col gap-2">{habits.filter((h) => h.dueToday || h.frequency === "TIMES_PER_WEEK").map((h) => <HabitRow key={h.id} h={h} date={date} />)}</ul>
        )}
      </section>
      <section aria-labelledby="h-rotinas" className="flex flex-col gap-3">
        <h2 id="h-rotinas" className="text-lg font-semibold">Rotinas</h2>
        {routines.filter((r) => r.dueToday).length === 0 ? (
          <Empty title="Nenhuma rotina para hoje"><Link to="/rotinas" className="font-medium text-brand-700">Montar uma rotina</Link></Empty>
        ) : routines.filter((r) => r.dueToday).map((r) => <RoutineCard key={r.id} r={r} date={date} />)}
      </section>
      <Link to="/impulsos" className="flex items-center justify-center gap-2 rounded-2xl border border-stone-300 bg-white p-4 text-sm font-medium text-stone-800 hover:bg-stone-100">
        <Flame className="size-4" aria-hidden /> Registrar um impulso
      </Link>
    </div>
  );
}

function HabitRow({ h, date }: { h: TodayHabitDTO; date: string }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (body: { status?: string; value?: number } | null) =>
      body === null ? api.del(`/habits/${h.id}/logs/${date}`) : api.put(`/habits/${h.id}/logs`, { date, ...body }),
    onSuccess: () => { setError(null); qc.invalidateQueries({ queryKey: ["today"] }); qc.invalidateQueries({ queryKey: ["habits"] }); },
    onError: (e) => setError(errorMessage(e)),
  });
  const isQty = h.type === "QUANTITY";
  const value = h.log?.value ?? 0;
  const doneNow = isQty ? value >= (h.targetValue ?? Infinity) && h.log?.status !== "SKIPPED" : h.log?.status === "DONE";
  const skipped = h.log?.status === "SKIPPED";
  const step = (h.targetValue ?? 1) >= 10 ? Math.round((h.targetValue ?? 10) / 10) : 1;
  const setQty = (v: number) => save.mutate({ value: Math.max(0, v), status: v >= (h.targetValue ?? Infinity) ? "DONE" : "PARTIAL" });
  const sub = h.frequency === "TIMES_PER_WEEK" ? `${h.weekDone} de ${h.timesPerWeek} nesta semana` : h.currentStreak ? plural(h.currentStreak, "dia seguido", "dias seguidos") : null;

  return (
    <li>
      <Card className={cx("flex items-center gap-3 p-3", doneNow && "border-brand-100 bg-brand-50/60")}>
        {!isQty ? (
          <button type="button" aria-pressed={doneNow} aria-label={doneNow ? `Desmarcar ${h.name}` : `Marcar ${h.name} como feito`}
            onClick={() => save.mutate(doneNow ? null : { status: "DONE" })} disabled={save.isPending}
            className={cx("flex size-11 shrink-0 items-center justify-center rounded-full border-2 transition-colors", doneNow ? "border-brand-700 bg-brand-700 text-white" : "border-stone-300 text-transparent hover:border-brand-500")}>
            <Check className="size-5" />
          </button>
        ) : null}
        <div className="min-w-0 flex-1">
          <p className={cx("truncate font-medium", skipped && "text-stone-400 line-through")}>{h.name}</p>
          <p className="text-xs text-stone-500">
            {isQty ? `${value} de ${h.targetValue} ${h.unit ?? ""}` : skipped ? "Pulado hoje" : sub ?? "Ainda não feito"}
            {isQty && sub ? ` · ${sub}` : ""}
          </p>
          {error ? <p className="text-xs text-red-700">{error}</p> : null}
        </div>
        {isQty ? (
          <div className="flex items-center gap-1">
            <button type="button" aria-label="Diminuir" onClick={() => setQty(value - step)} disabled={save.isPending || value <= 0} className="rounded-lg border border-stone-300 p-2 disabled:opacity-40"><Minus className="size-4" /></button>
            <button type="button" aria-label="Aumentar" onClick={() => setQty(value + step)} disabled={save.isPending} className="rounded-lg border border-stone-300 p-2"><Plus className="size-4" /></button>
          </div>
        ) : null}
        {!doneNow ? (
          <button type="button" title={skipped ? "Desfazer folga" : "Pular hoje (não quebra a sequência)"} aria-label={skipped ? "Desfazer folga" : "Pular hoje"}
            onClick={() => save.mutate(skipped ? null : { status: "SKIPPED", value: 0 })} className="rounded-lg p-2 text-stone-400 hover:bg-stone-100 hover:text-stone-700">
            <SkipForward className="size-4" />
          </button>
        ) : null}
      </Card>
    </li>
  );
}

function RoutineCard({ r, date }: { r: TodayRoutineDTO; date: string }) {
  const qc = useQueryClient();
  const toggle = useMutation({
    mutationFn: ({ aid, status }: { aid: string; status: "DONE" | null }) => api.put(`/routines/${r.id}/activities/${aid}/log`, { date, status }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["today"] }); qc.invalidateQueries({ queryKey: ["habits"] }); },
  });
  const completed = r.run?.completed ?? {};
  const count = r.activities.filter((a) => completed[a.id]).length;
  return (
    <Card>
      <div className="mb-2 flex items-baseline justify-between">
        <div>
          <h3 className="font-medium">{r.name}</h3>
          <p className="text-xs text-stone-500">{TIME_OF_DAY_LABELS[r.timeOfDay]}{r.startTime ? ` · ${r.startTime}` : ""}</p>
        </div>
        <span className="text-sm text-stone-500">{count}/{r.activities.length}</span>
      </div>
      {r.activities.length === 0 ? <p className="text-sm text-stone-500">Sem atividades. <Link to="/rotinas" className="text-brand-700">Adicionar</Link></p> : (
        <ul className="flex flex-col">
          {r.activities.map((a) => {
            const on = !!completed[a.id];
            return (
              <li key={a.id}>
                <label className="flex min-h-11 items-center gap-3 rounded-lg px-1 hover:bg-stone-50">
                  <input type="checkbox" className="size-5 accent-brand-700" checked={on} disabled={toggle.isPending}
                    onChange={() => toggle.mutate({ aid: a.id, status: on ? null : "DONE" })} />
                  <span className={cx("flex-1 text-sm", on && "text-stone-400 line-through")}>{a.title}</span>
                  {a.durationMinutes ? <span className="text-xs text-stone-400">{a.durationMinutes} min</span> : null}
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function QuickMood() {
  const qc = useQueryClient();
  const [saved, setSaved] = useState<number | null>(null);
  const save = useMutation({
    mutationFn: (mood: number) => api.post("/mood", { mood }),
    onSuccess: (_d, mood) => { setSaved(mood); qc.invalidateQueries({ queryKey: ["mood"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); },
  });
  return (
    <Card>
      <p className="mb-2 text-sm font-medium text-stone-700">{saved ? `Registrado: ${MOOD_LABELS[saved - 1]}. ` : "Como você está agora?"}
        {saved ? <Link to="/humor" className="text-brand-700">Adicionar detalhes</Link> : null}
      </p>
      <div className="flex justify-between gap-1" role="group" aria-label="Humor de 1 a 5">
        {MOOD_FACES.map((face, i) => (
          <button key={i} type="button" aria-label={MOOD_LABELS[i]} title={MOOD_LABELS[i]} disabled={save.isPending}
            onClick={() => save.mutate(i + 1)}
            className={cx("flex-1 rounded-xl py-2 text-2xl hover:bg-stone-100", saved === i + 1 && "bg-brand-50 ring-2 ring-brand-500")}>
            {face}
          </button>
        ))}
      </div>
    </Card>
  );
}
