// Envia os lembretes diários como notificações no celular.
// Roda no GitHub Actions a cada 15 minutos (.github/workflows/lembretes.yml).
// Precisa do segredo NEON_DATABASE_URL (connection string do Neon) no repositório.
import { neon } from '@neondatabase/serverless';
import webpush from 'web-push';

const APP_URL = 'https://kaduferreira10.github.io/H-bitos-e-rotinas/';
const DEFAULT_TEXT = 'Como foi seu dia? Toque para registrar seus hábitos ✍️';

if (!process.env.NEON_DATABASE_URL) {
  console.log('Segredo NEON_DATABASE_URL não configurado: nada a fazer.');
  process.exit(0);
}
const sql = neon(process.env.NEON_DATABASE_URL);

// 1) Chaves de envio (VAPID). Geradas uma única vez e guardadas no banco,
//    numa tabela que o app não consegue ler (só a chave pública é exposta).
let [cfg] = await sql`select public_key, private_key from hab_push_config where id = 1`;
if (!cfg) {
  const keys = webpush.generateVAPIDKeys();
  await sql`insert into hab_push_config (id, public_key, private_key)
            values (1, ${keys.publicKey}, ${keys.privateKey}) on conflict (id) do nothing`;
  [cfg] = await sql`select public_key, private_key from hab_push_config where id = 1`;
  console.log('Chaves de notificação criadas.');
}
webpush.setVapidDetails(APP_URL, cfg.public_key, cfg.private_key);

// 2) Lembretes que já passaram do horário hoje (no fuso de cada um) e ainda não foram enviados.
//    A tarefa do GitHub pode atrasar alguns minutos; por isso a janela vai até o fim do dia.
const due = await sql`
  select r.id, r.user_id, r.texto, r.tz, (now() at time zone r.tz)::date as hoje
  from hab_lembretes r
  where r.ativo
    and extract(dow from now() at time zone r.tz)::int = any (r.dias)
    and (now() at time zone r.tz)::time >= r.hora
    and (r.last_sent is null or r.last_sent < (now() at time zone r.tz)::date)`;
console.log(`${due.length} lembrete(s) para enviar.`);

// Lembrete de humor: não precisa avisar quem já marcou o humor hoje (no fuso do lembrete).
async function moodDoneToday(r) {
  if (!/humor/i.test(r.texto || '')) return false;
  try {
    const [x] = await sql`
      select 1 from hab_humor
      where user_id = ${r.user_id} and card_id is null
        and (ts at time zone ${r.tz})::date = (now() at time zone ${r.tz})::date
      limit 1`;
    return Boolean(x);
  } catch {
    return false; // tabela de humor ainda não criada: envia normalmente
  }
}

// Lembrete de um card (hábito bom ou rotina): o id é "c:<card>:<único>".
// Não avisa se o card já foi marcado hoje; o texto usa o nome atual do card.
async function cardReminder(r) {
  const cardId = r.id.startsWith('c:') ? r.id.split(':')[1] : null;
  if (!cardId) return null;
  const [c] = await sql`select emoji, name from hab_cards where id = ${cardId} and user_id = ${r.user_id}`;
  if (!c) return { skip: 'card excluído' };
  const [done] = await sql`
    select 1 from hab_registros
    where card_id = ${cardId} and user_id = ${r.user_id}
      and (ts at time zone ${r.tz})::date = (now() at time zone ${r.tz})::date
    limit 1`;
  if (done) return { skip: 'já feito hoje' };
  return { body: `${c.emoji || '🔔'} ${c.name}: ainda não marcado hoje. Toque para marcar ✅`, hash: 'card=' + cardId };
}

for (const r of due) {
  if (await moodDoneToday(r)) {
    await sql`update hab_lembretes set last_sent = ${r.hoje} where id = ${r.id}`;
    console.log(`Lembrete ${r.id}: humor já marcado hoje, pulado.`);
    continue;
  }
  const card = await cardReminder(r);
  if (card?.skip) {
    await sql`update hab_lembretes set last_sent = ${r.hoje} where id = ${r.id}`;
    console.log(`Lembrete ${r.id}: ${card.skip}, pulado.`);
    continue;
  }
  const subs = await sql`select endpoint, p256dh, auth from hab_push_inscricoes where user_id = ${r.user_id}`;
  const payload = JSON.stringify({ title: 'Hábitos e Rotinas', body: card?.body || r.texto || DEFAULT_TEXT, url: APP_URL, hash: card?.hash, tag: 'lembrete-' + r.id });
  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3 * 3600 });
      sent++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) {
        // celular desinstalou ou revogou a permissão: remove a inscrição
        await sql`delete from hab_push_inscricoes where endpoint = ${s.endpoint}`;
      } else {
        console.error('Falha ao enviar:', e.statusCode || '', e.body || e.message);
      }
    }
  }
  await sql`update hab_lembretes set last_sent = ${r.hoje} where id = ${r.id}`;
  console.log(`Lembrete ${r.id}: enviado para ${sent} aparelho(s).`);
}
