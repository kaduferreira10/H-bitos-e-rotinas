import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Pencil, Plus, Trash2 } from "lucide-react";
import type { HabitDTO, RoutineDTO } from "@app/shared";
import { api, errorMessage } from "../lib/api";
import { TIME_OF_DAY_LABELS, WEEKDAYS_SHORT } from "../lib/format";
import { Button, Card, Chips, Empty, ErrorText, Modal, PageHeader, Select, Spinner, TextArea, TextInput } from "../components/ui";

export function RoutinesPage() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<RoutineDTO | "new" | null>(null);
  const list = useQuery({ queryKey: ["routines"], queryFn: () => api.get<RoutineDTO[]>("/routines") });
  const habits = useQuery({ queryKey: ["habits", false], queryFn: () => api.get<HabitDTO[]>("/habits?archived=false") });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["routines"] }); qc.invalidateQueries({ queryKey: ["today"] }); };
  const archive = useMutation({ mutationFn: (r: RoutineDTO) => api.patch(`/routines/${r.id}`, { archived: true }), onSuccess: refresh });

  return (
    <div>
      <PageHeader title="Rotinas" subtitle="Sequências de atividades para cada momento do dia" action={<Button onClick={() => setEditing("new")}><Plus className="size-4" /> Nova</Button>} />
      {list.isPending ? <Spinner /> : list.isError ? <ErrorText>{errorMessage(list.error)}</ErrorText> : list.data.length === 0 ? (
        <Empty title="Nenhuma rotina ainda">Ex.: “Manhã”: beber água, alongar, revisar o dia.</Empty>
      ) : (
        <div className="flex flex-col gap-3">
          {list.data.map((r) => (
            <Card key={r.id}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <h2 className="font-medium">{r.name}</h2>
                  <p className="text-xs text-stone-500">
                    {TIME_OF_DAY_LABELS[r.timeOfDay]}{r.startTime ? ` · ${r.startTime}` : ""} · {r.weekdays.length ? r.weekdays.map((d) => WEEKDAYS_SHORT[d]).join(", ") : "todos os dias"}
                  </p>
                </div>
                <button type="button" aria-label={`Editar ${r.name}`} onClick={() => setEditing(r)} className="rounded-lg p-2 text-stone-500 hover:bg-stone-100"><Pencil className="size-4" /></button>
                <button type="button" aria-label={`Arquivar ${r.name}`} title="Arquivar" onClick={() => archive.mutate(r)} className="rounded-lg p-2 text-stone-500 hover:bg-stone-100"><Archive className="size-4" /></button>
              </div>
              <Activities routine={r} habits={habits.data ?? []} onChange={refresh} />
            </Card>
          ))}
        </div>
      )}
      <Modal open={editing !== null} title={editing === "new" ? "Nova rotina" : "Editar rotina"} onClose={() => setEditing(null)}>
        {editing !== null ? <RoutineForm routine={editing === "new" ? null : editing} onDone={() => { setEditing(null); refresh(); }} /> : null}
      </Modal>
    </div>
  );
}

function Activities({ routine, habits, onChange }: { routine: RoutineDTO; habits: HabitDTO[]; onChange: () => void }) {
  const [title, setTitle] = useState("");
  const [habitId, setHabitId] = useState("");
  const [minutes, setMinutes] = useState("");
  const add = useMutation({
    mutationFn: () => api.post(`/routines/${routine.id}/activities`, { title, habitId: habitId || null, durationMinutes: minutes ? Number(minutes) : null }),
    onSuccess: () => { setTitle(""); setHabitId(""); setMinutes(""); onChange(); },
  });
  const remove = useMutation({ mutationFn: (aid: string) => api.del(`/routines/${routine.id}/activities/${aid}`), onSuccess: onChange });
  const habitName = (id: string | null) => habits.find((h) => h.id === id)?.name;
  return (
    <div className="mt-3 border-t border-stone-100 pt-3">
      <ol className="mb-3 flex flex-col gap-1">
        {routine.activities.map((a, i) => (
          <li key={a.id} className="flex items-center gap-2 text-sm">
            <span className="w-5 text-right text-stone-400">{i + 1}.</span>
            <span className="flex-1">{a.title}{a.durationMinutes ? <span className="text-stone-400"> · {a.durationMinutes} min</span> : null}
              {a.habitId ? <span className="ml-1 rounded bg-brand-50 px-1.5 py-0.5 text-xs text-brand-700">marca “{habitName(a.habitId) ?? "hábito"}”</span> : null}
            </span>
            <button type="button" aria-label={`Remover ${a.title}`} onClick={() => remove.mutate(a.id)} className="rounded p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-700"><Trash2 className="size-4" /></button>
          </li>
        ))}
      </ol>
      <form onSubmit={(e) => { e.preventDefault(); if (title.trim()) add.mutate(); }} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_10rem_6rem_auto]">
        <input aria-label="Nova atividade" placeholder="Nova atividade" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} className="min-h-10 rounded-xl border border-stone-300 px-3 text-sm" />
        <select aria-label="Marcar hábito ao concluir" value={habitId} onChange={(e) => setHabitId(e.target.value)} className="col-span-2 min-h-10 rounded-xl border border-stone-300 px-2 text-sm sm:col-span-1">
          <option value="">Sem hábito ligado</option>
          {habits.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
        </select>
        <input aria-label="Minutos" placeholder="min" type="number" min="1" max="600" value={minutes} onChange={(e) => setMinutes(e.target.value)} className="min-h-10 rounded-xl border border-stone-300 px-3 text-sm" />
        <Button type="submit" variant="secondary" loading={add.isPending} aria-label="Adicionar atividade"><Plus className="size-4" /></Button>
      </form>
      {add.isError ? <p className="mt-1 text-xs text-red-700">{errorMessage(add.error)}</p> : null}
    </div>
  );
}

function RoutineForm({ routine, onDone }: { routine: RoutineDTO | null; onDone: () => void }) {
  const [name, setName] = useState(routine?.name ?? "");
  const [description, setDescription] = useState(routine?.description ?? "");
  const [timeOfDay, setTimeOfDay] = useState(routine?.timeOfDay ?? "MORNING");
  const [startTime, setStartTime] = useState(routine?.startTime ?? "");
  const [weekdays, setWeekdays] = useState<string[]>(routine?.weekdays.map(String) ?? []);
  const save = useMutation({
    mutationFn: () => {
      const body = { name, description, timeOfDay, startTime: startTime || null, weekdays: weekdays.map(Number) };
      return routine ? api.patch(`/routines/${routine.id}`, body) : api.post("/routines", body);
    },
    onSuccess: onDone,
  });
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }} className="flex flex-col gap-4">
      <TextInput label="Nome" required maxLength={80} placeholder="Ex.: Manhã" value={name} onChange={(e) => setName(e.target.value)} />
      <TextArea label="Descrição (opcional)" maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
      <div className="grid grid-cols-2 gap-3">
        <Select label="Momento" value={timeOfDay} onChange={(e) => setTimeOfDay(e.target.value as typeof timeOfDay)}>
          {Object.entries(TIME_OF_DAY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
        <TextInput label="Horário (opcional)" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
      </div>
      <Chips label="Dias (nenhum = todos)" values={weekdays} onChange={setWeekdays} options={WEEKDAYS_SHORT.map((d, i) => ({ value: String(i), label: d }))} />
      <ErrorText>{save.isError ? errorMessage(save.error) : null}</ErrorText>
      <Button type="submit" loading={save.isPending}>{routine ? "Salvar" : "Criar rotina"}</Button>
    </form>
  );
}
