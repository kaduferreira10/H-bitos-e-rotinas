import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import type { EmotionDTO, MoodDTO } from "@app/shared";
import { api, errorMessage } from "../lib/api";
import { MOOD_FACES, MOOD_LABELS, emotionLabel, formatDateTime } from "../lib/format";
import { Button, Card, Chips, ErrorText, PageHeader, Segmented, Spinner, TextArea } from "../components/ui";

export function MoodPage() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["mood"], queryFn: () => api.get<MoodDTO[]>("/mood") });
  const emotions = useQuery({ queryKey: ["emotions"], queryFn: () => api.get<EmotionDTO[]>("/emotions"), staleTime: Infinity });
  const [mood, setMood] = useState(3);
  const [energy, setEnergy] = useState<number | null>(null);
  const [stress, setStress] = useState<number | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const refresh = () => { qc.invalidateQueries({ queryKey: ["mood"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); };
  const save = useMutation({
    mutationFn: () => api.post("/mood", { mood, energy, stress, emotions: chosen, note }),
    onSuccess: () => { setChosen([]); setNote(""); setEnergy(null); setStress(null); refresh(); },
  });
  const remove = useMutation({ mutationFn: (id: string) => api.del(`/mood/${id}`), onSuccess: refresh });
  const scale = (v: number | null, set: (n: number | null) => void, label: string, low: string, high: string) => (
    <Segmented label={`${label} (1 = ${low}, 5 = ${high})`} value={v ?? 0} onChange={(n) => set(n === v ? null : n)} options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }))} />
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Humor" subtitle="Como você está se sentindo" />
      <Card>
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }} className="flex flex-col gap-4">
          <Segmented label="Humor" value={mood} onChange={setMood} options={MOOD_FACES.map((f, i) => ({ value: i + 1, label: <span className="text-xl">{f}</span>, title: MOOD_LABELS[i] }))} />
          <p className="-mt-2 text-sm text-stone-600">{MOOD_LABELS[mood - 1]}</p>
          {scale(energy, setEnergy, "Energia", "baixa", "alta")}
          {scale(stress, setStress, "Estresse", "baixo", "alto")}
          {emotions.data ? <Chips label="Emoções" values={chosen} onChange={setChosen} options={emotions.data.map((e) => ({ value: e.code, label: emotionLabel(e.code) }))} /> : null}
          <TextArea label="Nota (cifrada)" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          <ErrorText>{save.isError ? errorMessage(save.error) : null}</ErrorText>
          <Button type="submit" loading={save.isPending}>Registrar</Button>
        </form>
      </Card>
      <section>
        <h2 className="mb-3 text-lg font-semibold">Últimos 30 dias</h2>
        {list.isPending ? <Spinner /> : list.data?.length ? (
          <ul className="flex flex-col gap-2">
            {list.data.map((m) => (
              <li key={m.id}>
                <Card className="flex items-start gap-3 p-3">
                  <span className="text-2xl" role="img" aria-label={MOOD_LABELS[m.mood - 1]}>{MOOD_FACES[m.mood - 1]}</span>
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="text-xs text-stone-500">{formatDateTime(m.recordedAt)}{m.energy ? ` · energia ${m.energy}` : ""}{m.stress ? ` · estresse ${m.stress}` : ""}</p>
                    {m.emotions.length ? <p>{m.emotions.map(emotionLabel).join(", ")}</p> : null}
                    {m.note ? <p className="text-stone-600">{m.note}</p> : null}
                  </div>
                  <button type="button" aria-label="Excluir registro" onClick={() => remove.mutate(m.id)} className="rounded p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-700"><Trash2 className="size-4" /></button>
                </Card>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-stone-500">Nenhum registro ainda.</p>}
      </section>
    </div>
  );
}
