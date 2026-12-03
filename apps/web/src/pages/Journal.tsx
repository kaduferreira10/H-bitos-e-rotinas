import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Plus, Trash2 } from "lucide-react";
import { JOURNAL_TYPES, type JournalDTO } from "@app/shared";
import { api, errorMessage } from "../lib/api";
import { JOURNAL_TYPE_LABELS, formatLongDate, plural } from "../lib/format";
import { Button, Card, Empty, ErrorText, Modal, PageHeader, Select, Spinner, TextArea, TextInput } from "../components/ui";

const PROMPTS: Record<string, string> = {
  FREE: "Escreva o que quiser…",
  DAILY_REFLECTION: "O que deu certo hoje? O que foi difícil? O que levo para amanhã?",
  WEEKLY_REVIEW: "Como foi a semana? Quais hábitos funcionaram? O que ajustar?",
  GRATITUDE: "Três coisas pelas quais sou grato(a) hoje…",
};

export function JournalPage() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<JournalDTO | "new" | null>(null);
  const list = useQuery({ queryKey: ["journal"], queryFn: () => api.get<JournalDTO[]>("/journal") });
  return (
    <div>
      <PageHeader title="Diário" subtitle={<span className="inline-flex items-center gap-1"><Lock className="size-3.5" aria-hidden /> Cifrado com uma chave só sua</span>}
        action={<Button onClick={() => setEditing("new")}><Plus className="size-4" /> Escrever</Button>} />
      {list.isPending ? <Spinner /> : list.isError ? <ErrorText>{errorMessage(list.error)}</ErrorText> : list.data.length === 0 ? (
        <Empty title="Nenhuma entrada ainda">Que tal uma reflexão rápida sobre o seu dia?</Empty>
      ) : (
        <ul className="flex flex-col gap-2">
          {list.data.map((j) => (
            <li key={j.id}>
              <button type="button" onClick={() => setEditing(j)} className="w-full text-left">
                <Card className="hover:border-stone-300">
                  <p className="text-xs text-stone-500">{formatLongDate(j.entryDate)} · {JOURNAL_TYPE_LABELS[j.type]} · {plural(j.wordCount, "palavra", "palavras")}</p>
                  {j.title ? <p className="mt-1 font-medium">{j.title}</p> : null}
                  <p className="mt-1 line-clamp-2 text-sm text-stone-600">{j.content}</p>
                </Card>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Modal open={editing !== null} title={editing === "new" ? "Nova entrada" : "Entrada do diário"} onClose={() => setEditing(null)}>
        {editing !== null ? <JournalForm entry={editing === "new" ? null : editing} onDone={() => { setEditing(null); qc.invalidateQueries({ queryKey: ["journal"] }); }} /> : null}
      </Modal>
    </div>
  );
}

function JournalForm({ entry, onDone }: { entry: JournalDTO | null; onDone: () => void }) {
  const [type, setType] = useState<(typeof JOURNAL_TYPES)[number]>(entry?.type ?? "DAILY_REFLECTION");
  const [title, setTitle] = useState(entry?.title ?? "");
  const [content, setContent] = useState(entry?.content ?? "");
  const save = useMutation({
    mutationFn: () => (entry ? api.patch(`/journal/${entry.id}`, { title, content }) : api.post("/journal", { type, title, content })),
    onSuccess: onDone,
  });
  const remove = useMutation({ mutationFn: () => api.del(`/journal/${entry!.id}`), onSuccess: onDone });
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }} className="flex flex-col gap-4">
      {!entry ? (
        <Select label="Tipo" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
          {JOURNAL_TYPES.map((t) => <option key={t} value={t}>{JOURNAL_TYPE_LABELS[t]}</option>)}
        </Select>
      ) : null}
      <TextInput label="Título (opcional)" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
      <TextArea label="Texto" required maxLength={50000} rows={10} placeholder={PROMPTS[type]} value={content} onChange={(e) => setContent(e.target.value)} />
      <ErrorText>{save.isError ? (errorMessage(save.error).includes("Já existe") ? "Você já tem uma entrada desse tipo para este período." : errorMessage(save.error)) : null}</ErrorText>
      <Button type="submit" loading={save.isPending}>Salvar</Button>
      {entry ? <Button type="button" variant="ghost" onClick={() => confirm("Excluir esta entrada?") && remove.mutate()}><Trash2 className="size-4" /> Excluir</Button> : null}
    </form>
  );
}
