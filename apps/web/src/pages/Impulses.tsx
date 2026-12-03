import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Pencil, Plus, Trash2 } from "lucide-react";
import type { BehaviorDTO, ImpulseDTO, TriggerDTO } from "@app/shared";
import { api, errorMessage } from "../lib/api";
import { OUTCOME_LABELS, TRIGGER_CATEGORY_LABELS, formatDateTime, plural } from "../lib/format";
import { Button, Card, Chips, Empty, ErrorText, Modal, PageHeader, Segmented, Select, Spinner, TextArea, TextInput } from "../components/ui";

export function ImpulsesPage() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<BehaviorDTO | "new" | null>(null);
  const [logging, setLogging] = useState<string | null>(null);
  const behaviors = useQuery({ queryKey: ["behaviors"], queryFn: () => api.get<BehaviorDTO[]>("/behaviors") });
  const events = useQuery({ queryKey: ["impulses"], queryFn: () => api.get<ImpulseDTO[]>("/impulses") });
  const triggers = useQuery({ queryKey: ["triggers"], queryFn: () => api.get<TriggerDTO[]>("/triggers") });
  const refresh = () => ["behaviors", "impulses", "triggers", "dashboard"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const removeEvent = useMutation({ mutationFn: (id: string) => api.del(`/impulses/${id}`), onSuccess: refresh });
  const nameOf = (id: string) => behaviors.data?.find((b) => b.id === id)?.name ?? "";
  const triggerName = (id: string) => triggers.data?.find((t) => t.id === id)?.name ?? "";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Impulsos" subtitle="Comportamentos que você quer mudar" action={<Button variant="secondary" onClick={() => setEditing("new")}><Plus className="size-4" /> Comportamento</Button>} />
      {behaviors.isPending ? <Spinner /> : behaviors.isError ? <ErrorText>{errorMessage(behaviors.error)}</ErrorText> : behaviors.data.length === 0 ? (
        <Empty title="Nenhum comportamento cadastrado">Ex.: “Rolar redes sociais à noite”, “Doces”, “Fumar”.</Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {behaviors.data.map((b) => (
            <Card key={b.id} className="flex flex-col gap-3">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <h2 className="font-medium">{b.name}</h2>
                  <p className="text-xs text-stone-500">{b.goalType === "QUIT" ? "Parar" : `Reduzir${b.dailyLimit != null ? ` (até ${b.dailyLimit} ${b.unit ?? ""}/dia)` : ""}`}</p>
                </div>
                <button type="button" aria-label={`Editar ${b.name}`} onClick={() => setEditing(b)} className="rounded-lg p-2 text-stone-500 hover:bg-stone-100"><Pencil className="size-4" /></button>
              </div>
              <div className="flex gap-6">
                <div><p className="text-2xl font-semibold tabular-nums">{b.currentStreakDays}</p><p className="text-xs text-stone-500">{b.currentStreakDays === 1 ? "dia" : "dias"} no controle</p></div>
                <div><p className="text-2xl font-semibold tabular-nums text-stone-500">{b.longestStreakDays}</p><p className="text-xs text-stone-500">recorde</p></div>
              </div>
              {b.motivation ? <p className="flex gap-1.5 text-sm text-stone-600"><Lock className="mt-0.5 size-3.5 shrink-0 text-stone-400" aria-label="cifrado" /> “{b.motivation}”</p> : null}
              <Button onClick={() => setLogging(b.id)}>Registrar impulso</Button>
            </Card>
          ))}
        </div>
      )}

      <section aria-labelledby="h-hist">
        <h2 id="h-hist" className="mb-3 text-lg font-semibold">Últimos 30 dias</h2>
        {events.data?.length ? (
          <ul className="flex flex-col gap-2">
            {events.data.map((e) => (
              <li key={e.id}>
                <Card className="flex items-start gap-3 p-3">
                  <div className="min-w-0 flex-1 text-sm">
                    <p><strong className="font-medium">{OUTCOME_LABELS[e.outcome]}</strong> · {nameOf(e.behaviorId)}{e.intensity ? ` · intensidade ${e.intensity}/10` : ""}{e.quantity != null ? ` · ${e.quantity}` : ""}</p>
                    <p className="text-xs text-stone-500">{formatDateTime(e.occurredAt)}{e.triggerIds.length ? ` · ${e.triggerIds.map(triggerName).join(", ")}` : ""}</p>
                    {e.notes ? <p className="mt-1 text-stone-600">{e.notes}</p> : null}
                  </div>
                  <button type="button" aria-label="Excluir registro" onClick={() => confirm("Excluir este registro?") && removeEvent.mutate(e.id)} className="rounded p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-700"><Trash2 className="size-4" /></button>
                </Card>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-stone-500">Nenhum registro ainda.</p>}
      </section>

      <Modal open={logging !== null} title="Registrar impulso" onClose={() => setLogging(null)}>
        {logging ? <ImpulseForm behaviorId={logging} behaviors={behaviors.data ?? []} triggers={triggers.data ?? []} onDone={() => { setLogging(null); refresh(); }} onTriggerCreated={refresh} /> : null}
      </Modal>
      <Modal open={editing !== null} title={editing === "new" ? "Novo comportamento" : "Editar comportamento"} onClose={() => setEditing(null)}>
        {editing !== null ? <BehaviorForm behavior={editing === "new" ? null : editing} onDone={() => { setEditing(null); refresh(); }} /> : null}
      </Modal>
    </div>
  );
}

function ImpulseForm({ behaviorId, behaviors, triggers, onDone, onTriggerCreated }: { behaviorId: string; behaviors: BehaviorDTO[]; triggers: TriggerDTO[]; onDone: () => void; onTriggerCreated: () => void }) {
  const [bid, setBid] = useState(behaviorId);
  const [outcome, setOutcome] = useState<"RESISTED" | "PARTIAL" | "GAVE_IN">("RESISTED");
  const [intensity, setIntensity] = useState(5);
  const [quantity, setQuantity] = useState("");
  const [triggerIds, setTriggerIds] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [newTrigger, setNewTrigger] = useState("");
  const [category, setCategory] = useState("EMOTIONAL");
  const save = useMutation({
    mutationFn: () => api.post("/impulses", { behaviorId: bid, outcome, intensity, triggerIds, notes, quantity: outcome !== "RESISTED" && quantity ? Number(quantity) : null }),
    onSuccess: onDone,
  });
  const addTrigger = useMutation({
    mutationFn: () => api.post<TriggerDTO>("/triggers", { name: newTrigger, category }),
    onSuccess: (t) => { setTriggerIds((ids) => [...ids, t.id]); setNewTrigger(""); onTriggerCreated(); },
  });
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }} className="flex flex-col gap-4">
      <Select label="Comportamento" value={bid} onChange={(e) => setBid(e.target.value)}>
        {behaviors.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </Select>
      <Segmented label="O que aconteceu?" value={outcome} onChange={setOutcome} options={(["RESISTED", "PARTIAL", "GAVE_IN"] as const).map((v) => ({ value: v, label: OUTCOME_LABELS[v] }))} />
      <div className="flex flex-col gap-1">
        <label htmlFor="intensity" className="text-sm font-medium text-stone-700">Intensidade da vontade: {intensity}/10</label>
        <input id="intensity" type="range" min={1} max={10} value={intensity} onChange={(e) => setIntensity(Number(e.target.value))} className="accent-brand-700" />
      </div>
      {outcome !== "RESISTED" ? <TextInput label="Quanto? (opcional)" type="number" min="0" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} /> : null}
      {triggers.length ? <Chips label="Gatilhos" values={triggerIds} onChange={setTriggerIds} options={triggers.map((t) => ({ value: t.id, label: t.name }))} /> : null}
      <div className="grid grid-cols-[1fr_auto_auto] items-end gap-2">
        <TextInput label="Novo gatilho" maxLength={60} placeholder="Ex.: tédio, celular na cama" value={newTrigger} onChange={(e) => setNewTrigger(e.target.value)} />
        <select aria-label="Categoria do gatilho" value={category} onChange={(e) => setCategory(e.target.value)} className="min-h-10 rounded-xl border border-stone-300 px-2 text-sm">
          {Object.entries(TRIGGER_CATEGORY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <Button type="button" variant="secondary" disabled={!newTrigger.trim()} loading={addTrigger.isPending} onClick={() => addTrigger.mutate()} aria-label="Adicionar gatilho"><Plus className="size-4" /></Button>
      </div>
      {addTrigger.isError ? <p className="text-xs text-red-700">{errorMessage(addTrigger.error)}</p> : null}
      <TextArea label="Notas (cifradas)" maxLength={4000} placeholder="O que você sentiu? O que ajudou?" value={notes} onChange={(e) => setNotes(e.target.value)} />
      <ErrorText>{save.isError ? errorMessage(save.error) : null}</ErrorText>
      <Button type="submit" loading={save.isPending}>Salvar</Button>
    </form>
  );
}

function BehaviorForm({ behavior, onDone }: { behavior: BehaviorDTO | null; onDone: () => void }) {
  const [name, setName] = useState(behavior?.name ?? "");
  const [goalType, setGoalType] = useState(behavior?.goalType ?? "REDUCE");
  const [dailyLimit, setDailyLimit] = useState(behavior?.dailyLimit?.toString() ?? "");
  const [unit, setUnit] = useState(behavior?.unit ?? "");
  const [motivation, setMotivation] = useState(behavior?.motivation ?? "");
  const save = useMutation({
    mutationFn: () => {
      const body = { name, goalType, unit, motivation, dailyLimit: goalType === "REDUCE" && dailyLimit ? Number(dailyLimit) : null };
      return behavior ? api.patch(`/behaviors/${behavior.id}`, body) : api.post("/behaviors", body);
    },
    onSuccess: onDone,
  });
  const archive = useMutation({ mutationFn: () => api.patch(`/behaviors/${behavior!.id}`, { archived: true }), onSuccess: onDone });
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }} className="flex flex-col gap-4">
      <TextInput label="Comportamento" required maxLength={80} placeholder="Ex.: Rolar redes sociais" value={name} onChange={(e) => setName(e.target.value)} />
      <Segmented label="Objetivo" value={goalType} onChange={setGoalType} options={[{ value: "REDUCE", label: "Reduzir" }, { value: "QUIT", label: "Parar" }]} />
      {goalType === "REDUCE" ? (
        <div className="grid grid-cols-2 gap-3">
          <TextInput label="Limite por dia" type="number" min="0" step="any" value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value)} />
          <TextInput label="Unidade" maxLength={30} placeholder="vezes, min…" value={unit} onChange={(e) => setUnit(e.target.value)} />
        </div>
      ) : null}
      <TextArea label="Por que você quer mudar? (cifrado)" maxLength={2000} value={motivation} onChange={(e) => setMotivation(e.target.value)} hint="Aparece quando você registrar um impulso." />
      <ErrorText>{save.isError ? errorMessage(save.error) : null}</ErrorText>
      <Button type="submit" loading={save.isPending}>{behavior ? "Salvar" : "Criar"}</Button>
      {behavior ? <Button type="button" variant="ghost" onClick={() => confirm("Arquivar este comportamento?") && archive.mutate()}>Arquivar</Button> : null}
      {behavior ? <p className="text-center text-xs text-stone-500">{plural(behavior.longestStreakDays, "dia", "dias")} de recorde</p> : null}
    </form>
  );
}
