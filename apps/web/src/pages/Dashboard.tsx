// Painel de evolução. Gráficos em SVG/HTML simples, seguindo o método da skill de visualização:
// sequencial = um só matiz (azul) do claro ao escuro; série única sem legenda (o título a nomeia);
// marcas finas, tooltip ao passar o mouse e tabela alternativa para cada gráfico.
import { useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { DashboardDTO } from "@app/shared";
import { api, errorMessage } from "../lib/api";
import { MOOD_LABELS, formatDate, plural } from "../lib/format";
import { Card, ErrorText, PageHeader, Spinner } from "../components/ui";

export function DashboardPage() {
  const q = useQuery({ queryKey: ["dashboard"], queryFn: () => api.get<DashboardDTO>("/dashboard") });
  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorText>{errorMessage(q.error)}</ErrorText>;
  const d = q.data;
  return (
    <div className="viz-root flex flex-col gap-6">
      <PageHeader title="Evolução" subtitle="Seus últimos 90 dias" />
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Hoje" value={`${d.habits.doneToday}/${d.habits.dueToday}`} hint="hábitos feitos" />
        <Stat label="7 dias" value={`${d.habits.completionRate7d}%`} hint="dos hábitos devidos" />
        <Stat label="30 dias" value={`${d.habits.completionRate30d}%`} hint="dos hábitos devidos" />
      </div>
      <Card><Heatmap cells={d.heatmap} /></Card>
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <h2 className="mb-3 font-semibold">Melhores sequências</h2>
          {d.bestStreaks.length ? (
            <ol className="flex flex-col gap-2 text-sm">
              {d.bestStreaks.map((s, i) => (
                <li key={s.habitId} className="flex items-baseline gap-2">
                  <span className="w-4 text-stone-400">{i + 1}</span>
                  <span className="flex-1 truncate">{s.name}</span>
                  <span className="tabular-nums font-medium">{s.currentStreak}</span>
                  <span className="w-20 text-right text-xs text-stone-500">recorde {s.longestStreak}</span>
                </li>
              ))}
            </ol>
          ) : <p className="text-sm text-stone-500">Crie hábitos para ver suas sequências.</p>}
        </Card>
        <Card><MoodChart points={d.mood} /></Card>
      </div>
      <Card>
        <h2 className="mb-3 font-semibold">Impulsos nos últimos 30 dias</h2>
        <div className="grid grid-cols-3 gap-3">
          <Stat label="Resisti" value={String(d.impulses.resisted)} />
          <Stat label="Em parte" value={String(d.impulses.partial)} />
          <Stat label="Cedi" value={String(d.impulses.gaveIn)} />
        </div>
        <TriggerBars items={d.impulses.byTrigger} />
      </Card>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-3">
      <p className="text-xs text-stone-500">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      {hint ? <p className="text-[11px] text-stone-500">{hint}</p> : null}
    </div>
  );
}

/** Tooltip posicionado dentro de um contêiner relativo. */
function useTooltip() {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ x: number; y: number; content: ReactNode } | null>(null);
  const show = (el: Element, content: ReactNode) => {
    const box = ref.current!.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    setTip({ x: r.left - box.left + r.width / 2, y: r.top - box.top, content });
  };
  const node = tip ? (
    <div role="tooltip" className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg bg-stone-900 px-2 py-1 text-xs whitespace-nowrap text-white shadow"
      style={{ left: tip.x, top: tip.y - 6 }}>{tip.content}</div>
  ) : null;
  return { ref, show, hide: () => setTip(null), node };
}

const LEVELS = ["var(--viz-empty)", "var(--viz-1)", "var(--viz-2)", "var(--viz-3)", "var(--viz-4)"];
const level = (c: { due: number; done: number }) => {
  if (!c.due) return 0;
  const r = c.done / c.due;
  return r === 0 ? 0 : r < 0.34 ? 1 : r < 0.67 ? 2 : r < 1 ? 3 : 4;
};

function Heatmap({ cells }: { cells: DashboardDTO["heatmap"] }) {
  const t = useTooltip();
  // colunas = semanas (domingo no topo), como um calendário
  const firstDow = new Date(`${cells[0]!.date}T00:00:00Z`).getUTCDay();
  const padded: (DashboardDTO["heatmap"][number] | null)[] = [...Array(firstDow).fill(null), ...cells];
  const weeks: (typeof padded)[] = [];
  for (let i = 0; i < padded.length; i += 7) weeks.push(padded.slice(i, i + 7));
  return (
    <div>
      <h2 className="font-semibold">Hábitos cumpridos por dia</h2>
      <p className="mb-3 text-xs text-stone-500">Cada quadrado é um dia; mais escuro = mais hábitos devidos cumpridos.</p>
      <div ref={t.ref} className="relative overflow-x-auto pb-1" onMouseLeave={t.hide}>
        <div className="flex gap-[2px]">
          {weeks.map((w, wi) => (
            <div key={wi} className="flex flex-col gap-[2px]">
              {w.map((c, di) => c ? (
                <div key={c.date} tabIndex={0} aria-label={`${formatDate(c.date)}: ${c.done} de ${c.due}`}
                  onMouseEnter={(e) => t.show(e.currentTarget, <><strong>{formatDate(c.date, { weekday: "short", day: "numeric", month: "short" })}</strong> · {c.due ? `${c.done} de ${c.due}` : "nada devido"}</>)}
                  onFocus={(e) => t.show(e.currentTarget, `${formatDate(c.date)} · ${c.done} de ${c.due}`)} onBlur={t.hide}
                  className="size-[14px] rounded-[3px] outline-offset-1 sm:size-4" style={{ background: LEVELS[level(c)], opacity: c.due ? 1 : 0.55 }} />
              ) : <div key={`p${di}`} className="size-[14px] sm:size-4" />)}
            </div>
          ))}
        </div>
        {t.node}
      </div>
      <div className="mt-2 flex items-center gap-1 text-[11px] text-stone-500" aria-hidden>
        Menos {LEVELS.map((c) => <span key={c} className="size-3 rounded-[3px]" style={{ background: c }} />)} Mais
      </div>
      <details className="mt-2 text-xs text-stone-600">
        <summary className="cursor-pointer">Ver como tabela</summary>
        <table className="mt-2 w-full text-left"><thead><tr><th>Dia</th><th>Feitos</th><th>Devidos</th></tr></thead>
          <tbody>{[...cells].reverse().filter((c) => c.due).map((c) => <tr key={c.date}><td>{formatDate(c.date)}</td><td>{c.done}</td><td>{c.due}</td></tr>)}</tbody>
        </table>
      </details>
    </div>
  );
}

function MoodChart({ points }: { points: DashboardDTO["mood"] }) {
  const t = useTooltip();
  const W = 320, H = 140, L = 20, R = 8, T = 8, B = 20;
  if (points.length < 2)
    return (<div><h2 className="mb-2 font-semibold">Humor médio por dia</h2><p className="text-sm text-stone-500">Registre seu humor em pelo menos 2 dias para ver a tendência.</p></div>);
  const t0 = Date.parse(`${points[0]!.date}T00:00:00Z`), t1 = Date.parse(`${points.at(-1)!.date}T00:00:00Z`);
  const x = (d: string) => L + ((Date.parse(`${d}T00:00:00Z`) - t0) / Math.max(1, t1 - t0)) * (W - L - R);
  const y = (m: number) => T + ((5 - m) / 4) * (H - T - B);
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(p.date).toFixed(1)},${y(p.mood).toFixed(1)}`).join(" ");
  return (
    <div>
      <h2 className="mb-2 font-semibold">Humor médio por dia</h2>
      <div ref={t.ref} className="relative" onMouseLeave={t.hide}>
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Humor médio por dia nos últimos 30 dias, de 1 a 5">
          {[1, 2, 3, 4, 5].map((m) => (
            <g key={m}>
              <line x1={L} x2={W - R} y1={y(m)} y2={y(m)} stroke="var(--viz-grid)" strokeWidth={1} />
              <text x={L - 6} y={y(m) + 3} textAnchor="end" className="fill-stone-500 text-[9px]">{m}</text>
            </g>
          ))}
          <text x={L} y={H - 4} className="fill-stone-500 text-[9px]">{formatDate(points[0]!.date)}</text>
          <text x={W - R} y={H - 4} textAnchor="end" className="fill-stone-500 text-[9px]">{formatDate(points.at(-1)!.date)}</text>
          <path d={path} fill="none" stroke="var(--viz-line)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {points.map((p) => (
            <g key={p.date}>
              <circle cx={x(p.date)} cy={y(p.mood)} r={4} fill="var(--viz-line)" stroke="white" strokeWidth={2} />
              {/* área de toque maior que a marca */}
              <circle cx={x(p.date)} cy={y(p.mood)} r={12} fill="transparent"
                onMouseEnter={(e) => t.show(e.currentTarget, <><strong>{formatDate(p.date)}</strong> · {p.mood} ({MOOD_LABELS[Math.round(p.mood) - 1]})</>)} />
            </g>
          ))}
        </svg>
        {t.node}
      </div>
      <details className="mt-2 text-xs text-stone-600">
        <summary className="cursor-pointer">Ver como tabela</summary>
        <table className="mt-2 w-full text-left"><thead><tr><th>Dia</th><th>Humor médio</th></tr></thead>
          <tbody>{points.map((p) => <tr key={p.date}><td>{formatDate(p.date)}</td><td>{p.mood}</td></tr>)}</tbody>
        </table>
      </details>
    </div>
  );
}

function TriggerBars({ items }: { items: DashboardDTO["impulses"]["byTrigger"] }) {
  if (!items.length) return <p className="mt-4 text-sm text-stone-500">Marque gatilhos nos registros para descobrir padrões.</p>;
  const max = Math.max(...items.map((i) => i.count));
  return (
    <div className="mt-4">
      <h3 className="mb-2 text-sm font-medium text-stone-700">Gatilhos mais frequentes</h3>
      <ul className="flex flex-col gap-[2px]">
        {items.map((i) => (
          <li key={i.name} className="grid grid-cols-[7rem_1fr_2.5rem] items-center gap-2 text-sm" title={`${i.name}: ${plural(i.count, "vez", "vezes")}`}>
            <span className="truncate text-stone-700">{i.name}</span>
            <span className="h-4 rounded-r-[4px]" style={{ width: `${(i.count / max) * 100}%`, background: "var(--viz-3)" }} />
            <span className="text-right tabular-nums text-stone-700">{i.count}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
