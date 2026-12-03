import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Pencil, Plus, Trash2 } from "lucide-react";
import type { HabitDTO } from "@app/shared";
import { api, errorMessage } from "../lib/api";
import { WEEKDAYS_SHORT, plural } from "../lib/format";
import { Button, Card, Chips, Empty, ErrorText, Modal, PageHeader, Segmented, Spinner, TextArea, TextInput } from "../components/ui";

function frequencyText(h: HabitDTO) {
  if (h.frequency === "DAILY") return "Todos os dias";
  if (h.frequency === "WEEKDAYS") return h.weekdays.map((d) => WEEKDAYS_SHORT[d]).join(", ");
  return `${h.timesPerWeek}x por semana`;
}

export function HabitsPage() {
  const [archived, setArchived] = useState(false);
  const [editing, setEditing] = useState<HabitDTO | "new" | null>(null);
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["habits", archived], queryFn: () => api.get<HabitDTO[]>(`/habits?archived=${archived}`) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["habits"] }); qc.invalidateQueries({ queryKey: ["today"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); };
  const archive = useMutation({ mutationFn: (h: HabitDTO) => api.patch(`/habits/${h.id}`, { archived: !h.archived }), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (h: HabitDTO) => api.del(`/habits/${h.id}`), onSuccess: refresh });

  return (
    <div>
      <PageHeader title="Hábitos" subtitle="O que você quer repetir" action={<Button onClick={() => setEditing("new")}><Plus className="size-4" /> Novo</Button>} />
      <Segmented label="Mostrar" value={archived ? "a" : "t"} onChange={(v) => setArchived(v === "a")} options={[{ value: "t", label: "Ativos" }, { value: "a", label: "Arquivados" }]} />
      <div className="mt-4">
        {list.isPending ? <Spinner /> : list.isError ? <ErrorText>{errorMessage(list.error)}</ErrorText> : list.data.length === 0 ? (
          <Empty title={archived ? "Nenhum hábito arquivado" : "Nenhum hábito ainda"}>{archived ? null : "Comece pequeno: um hábito que leve menos de 2 minutos."}</Empty>
        ) : (
          <ul className="flex flex-col gap-2">
            {list.data.map((h) => (
              <li key={h.id}>
                <Card className="flex items-center gap-3 p-3">
                  <span className="size-3 shrink-0 rounded-full" style={{ background: h.color ?? "#1b64be" }} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{h.name}</p>
                    <p className="text-xs text-stone-500">
                      {frequencyText(h)}{h.type === "QUANTITY" ? ` · meta ${h.targetValue} ${h.unit ?? ""}` : ""}
                      {" · "}sequência {h.frequency === "TIMES_PER_WEEK" ? plural(h.currentStreak, "semana", "semanas") : plural(h.currentStreak, "dia", "dias")} (recorde {h.longestStreak})
                    </p>
                  </div>
                  {!h.archived ? <button type="button" aria-label={`Editar ${h.name}`} onClick={() => setEditing(h)} className="rounded-lg p-2 text-stone-500 hover:bg-stone-100"><Pencil className="size-4" /></button> : null}
                  <button type="button" aria-label={h.archived ? `Reativar ${h.name}` : `Arquivar ${h.name}`} title={h.archived ? "Reativar" : "Arquivar (mantém o histórico)"} onClick={() => archive.mutate(h)} className="rounded-lg p-2 text-stone-500 hover:bg-stone-100">
                    {h.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
                  </button>
                  {h.archived ? (
                    <button type="button" aria-label={`Excluir ${h.name}`} title="Excluir com todo o histórico"
                      onClick={() => confirm(`Excluir "${h.name}" e todo o histórico? Isso não pode ser desfeito.`) && remove.mutate(h)} className="rounded-lg p-2 text-red-700 hover:bg-red-50">
                      <Trash2 className="size-4" />
                    </button>
                  ) : null}
                </Card>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Modal open={editing !== null} title={editing === "new" ? "Novo hábito" : "Editar hábito"} onClose={() => setEditing(null)}>
        {editing !== null ? <HabitForm habit={editing === "new" ? null : editing} onDone={() => { setEditing(null); refresh(); }} /> : null}
      </Modal>
    </div>
  );
}

const COLORS = ["#1b64be", "#00a888", "#e76624", "#6a4ce2", "#e24d8b", "#d28e05"];

function HabitForm({ habit, onDone }: { habit: HabitDTO | null; onDone: () => void }) {
  const [name, setName] = useState(habit?.name ?? "");
  const [description, setDescription] = useState(habit?.description ?? "");
  const [type, setType] = useState(habit?.type ?? "BOOLEAN");
  const [targetValue, setTarget] = useState(habit?.targetValue?.toString() ?? "");
  const [unit, setUnit] = useState(habit?.unit ?? "");
  const [frequency, setFrequency] = useState(habit?.frequency ?? "DAILY");
  const [weekdays, setWeekdays] = useState<string[]>(habit?.weekdays.map(String) ?? ["1", "2", "3", "4", "5"]);
  const [timesPerWeek, setTimes] = useState(habit?.timesPerWeek ?? 3);
  const [color, setColor] = useState(habit?.color ?? COLORS[0]!);
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name, description, type, frequency, color, unit: type === "QUANTITY" ? unit : null,
        targetValue: type === "QUANTITY" ? Number(targetValue) : null,
        weekdays: weekdays.map(Number), timesPerWeek: frequency === "TIMES_PER_WEEK" ? timesPerWeek : null,
      };
      return habit ? api.patch(`/habits/${habit.id}`, body) : api.post("/habits", body);
    },
    onSuccess: onDone,
  });
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <TextInput label="Nome" required maxLength={80} placeholder="Ex.: Ler 10 páginas" value={name} onChange={(e) => setName(e.target.value)} />
      <TextArea label="Descrição (opcional)" maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
      <Segmented label="Tipo" value={type} onChange={setType} options={[{ value: "BOOLEAN", label: "Feito / não feito" }, { value: "QUANTITY", label: "Com meta numérica" }]} />
      {type === "QUANTITY" ? (
        <div className="grid grid-cols-2 gap-3">
          <TextInput label="Meta por dia" type="number" inputMode="decimal" min="0.01" step="any" required value={targetValue} onChange={(e) => setTarget(e.target.value)} />
          <TextInput label="Unidade" maxLength={30} placeholder="copos, min…" value={unit} onChange={(e) => setUnit(e.target.value)} />
        </div>
      ) : null}
      <Segmented label="Frequência" value={frequency} onChange={setFrequency}
        options={[{ value: "DAILY", label: "Todo dia" }, { value: "WEEKDAYS", label: "Dias da semana" }, { value: "TIMES_PER_WEEK", label: "X por semana" }]} />
      {frequency === "WEEKDAYS" ? <Chips label="Quais dias" values={weekdays} onChange={setWeekdays} options={WEEKDAYS_SHORT.map((d, i) => ({ value: String(i), label: d }))} /> : null}
      {frequency === "TIMES_PER_WEEK" ? <Segmented label="Vezes por semana" value={timesPerWeek} onChange={setTimes} options={[1, 2, 3, 4, 5, 6].map((n) => ({ value: n, label: String(n) }))} /> : null}
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-stone-700">Cor</span>
        <div className="flex gap-2">
          {COLORS.map((c) => (
            <button key={c} type="button" aria-label={`Cor ${c}`} aria-pressed={color === c} onClick={() => setColor(c)}
              className={`size-8 rounded-full ${color === c ? "ring-2 ring-stone-900 ring-offset-2" : ""}`} style={{ background: c }} />
          ))}
        </div>
      </div>
      <ErrorText>{save.isError ? errorMessage(save.error) : null}</ErrorText>
      <Button type="submit" loading={save.isPending}>{habit ? "Salvar" : "Criar hábito"}</Button>
    </form>
  );
}
