import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";
import { createMailer } from "../_shared/mail.ts";
import { cleanNotice, Notice, noticeMail, noticePushPayload } from "../_shared/notice.ts";

// Avisos a las familias (pestaña «Avisos» del panel, solo admin): un email a cada una y
// una notificación a cada móvil donde la haya activado.
//
//   { action: 'publicKey' }           clave pública para activar las notificaciones
//                                     (cualquier usuario con sesión)
//   { action: 'test', notice, channels }  se lo manda solo a quien lo envía, para verlo antes
//   { action: 'start', notice, target, channels }  guarda el aviso y la lista de destinatarios.
//                                     target: { type: 'all' } (por defecto), { type: 'user', id }
//                                     o { type: 'group', id }. Siempre solo a quien lo haya aceptado.
//                                     channels: 'both' (por defecto), 'email' o 'push'.
//   { action: 'continue', noticeId }  manda la siguiente tanda; el panel repite hasta
//                                     que no queda nadie (así no se pasa del tiempo máximo
//                                     de una función ni del límite de envíos del correo)
//
// El email usa los secretos SMTP_USER y SMTP_PASS de siempre. Las claves de las
// notificaciones (VAPID) las crea esta función la primera vez y las guarda en la tabla
// push_keys, que solo puede leer el servidor.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status });

/** Destinatarios por tanda: unos 15 emails caben de sobra en el tiempo de una llamada. */
const BATCH_SIZE = 15;

interface PushTarget { id: string; endpoint: string; p256dh: string; auth: string }

type Channels = 'both' | 'email' | 'push';

const cleanChannels = (raw: unknown): Channels => {
  if (raw === undefined || raw === null || raw === 'both') return 'both';
  if (raw === 'email' || raw === 'push') return raw;
  throw new Error('Elige si va por email, notificación o ambos.');
};

interface VapidKeys { publicKey: string; privateKey: string }

/** Claves VAPID del club: se crean la primera vez y se guardan (solo las lee el servidor). */
async function vapidKeys(admin: any): Promise<VapidKeys> {
  const read = async () => {
    const { data } = await admin.from('push_keys').select('public_key, private_key').maybeSingle();
    return data ? { publicKey: data.public_key, privateKey: data.private_key } : null;
  };
  const existing = await read();
  if (existing) return existing;
  const keys = webpush.generateVAPIDKeys();
  // Si dos llamadas llegan a la vez, se queda la primera que se guardó
  await admin.from('push_keys').upsert({ id: true, public_key: keys.publicKey, private_key: keys.privateKey }, { onConflict: 'id', ignoreDuplicates: true });
  const saved = await read();
  if (!saved) throw new Error('No se pudieron preparar las notificaciones.');
  return saved;
}

function pushSender({ publicKey, privateKey }: VapidKeys) {
  const vapidDetails = { subject: 'mailto:administracion@urosderivas.com', publicKey, privateKey };
  /** 'sent', 'failed' o 'gone' (el móvil ya no acepta avisos: se borra) */
  return async (target: PushTarget, payload: string): Promise<'sent' | 'failed' | 'gone'> => {
    try {
      const req = webpush.generateRequestDetails(
        { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
        payload,
        { vapidDetails, TTL: 4 * 24 * 3600, urgency: 'normal' },
      );
      const res = await fetch(req.endpoint, {
        method: req.method,
        headers: req.headers as Record<string, string>,
        body: req.body ? new Uint8Array(req.body) : undefined,
      });
      await res.body?.cancel();
      if (res.status === 404 || res.status === 410) return 'gone';
      if (!res.ok) console.error('Notificación rechazada', res.status, new URL(target.endpoint).host);
      return res.ok ? 'sent' : 'failed';
    } catch (err) {
      console.error('No se pudo mandar la notificación:', err);
      return 'failed';
    }
  };
}

/** Manda el aviso a unas personas: email y notificaciones. Devuelve los recuentos. */
async function deliver(
  admin: any, notice: Notice,
  people: { userId: string; email: string | null; firstName: string; token?: string }[],
  channels: Channels,
): Promise<{ results: { userId: string; email: 'sent' | 'failed' | 'none'; pushSent: number; pushFailed: number }[] }> {
  const mailer = channels === 'push' ? null : createMailer('main');
  const push = pushSender(await vapidKeys(admin));
  const { data: subs } = people.length && channels !== 'email'
    ? await admin.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').in('user_id', people.map(p => p.userId))
    : { data: [] };
  const gone: string[] = [];
  const results = [];
  try {
    for (const person of people) {
      let email: 'sent' | 'failed' | 'none' = 'none';
      if (person.email && channels !== 'push') {
        email = mailer && await mailer.send(noticeMail(notice, { email: person.email, firstName: person.firstName, unsubscribeToken: person.token }))
          ? 'sent' : 'failed';
      }
      let pushSent = 0, pushFailed = 0;
      const payload = noticePushPayload(notice, person.firstName);
      for (const sub of (subs || []).filter((s: any) => s.user_id === person.userId)) {
        const r = await push(sub, payload);
        if (r === 'sent') pushSent++;
        else if (r === 'gone') gone.push(sub.id);
        else pushFailed++;
      }
      results.push({ userId: person.userId, email, pushSent, pushFailed });
    }
  } finally {
    mailer?.close();
  }
  if (gone.length) await admin.from('push_subscriptions').delete().in('id', gone);
  return { results };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A quién va el aviso: todos, una persona o un grupo (con un nombre para el historial). */
async function resolveTarget(admin: any, raw: any): Promise<{
  audience: 'all' | 'user' | 'group'; userId: string | null; groupId: string | null; label: string;
}> {
  const type = raw?.type ?? 'all';
  if (type === 'all') return { audience: 'all', userId: null, groupId: null, label: 'Todos' };
  const id = typeof raw?.id === 'string' && UUID.test(raw.id) ? raw.id : null;
  if (type === 'user' && id) {
    const { data } = await admin.auth.admin.getUserById(id);
    if (!data?.user) throw new Error('No se encuentra a esa persona.');
    const { data: profile } = await admin.from('user_profiles').select('first_name, last_name').eq('user_id', id).maybeSingle();
    const name = `${profile?.first_name || ''} ${profile?.last_name || ''}`.trim();
    const email = data.user.email || '';
    return { audience: 'user', userId: id, groupId: null, label: (name ? `${name} (${email})` : email).slice(0, 200) };
  }
  if (type === 'group' && id) {
    const { data: group } = await admin.from('notice_groups').select('name').eq('id', id).maybeSingle();
    if (!group) throw new Error('Ese grupo ya no existe.');
    return { audience: 'group', userId: null, groupId: id, label: `Grupo «${group.name}»` };
  }
  throw new Error('Elige a quién enviar el aviso.');
}

async function progress(admin: any, noticeId: string) {
  const { data } = await admin.from('notice_deliveries').select('email_status, push_sent, push_failed, done').eq('notice_id', noticeId);
  const rows = data || [];
  return {
    total: rows.length,
    remaining: rows.filter((r: any) => !r.done).length,
    emailSent: rows.filter((r: any) => r.email_status === 'sent').length,
    emailFailed: rows.filter((r: any) => r.email_status === 'failed').length,
    pushSent: rows.reduce((n: number, r: any) => n + r.push_sent, 0),
    pushFailed: rows.reduce((n: number, r: any) => n + r.push_failed, 0),
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
      auth: { persistSession: false },
    });

    // Solo administradores
    const token = (req.headers.get('Authorization') || '').replace('Bearer ', '');
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) throw new Error('Inicia sesión otra vez.');

    const body = await req.json();

    if (body.action === 'publicKey') {
      return json({ publicKey: (await vapidKeys(admin)).publicKey });
    }

    const { data: role } = await admin.from('user_roles').select('role').eq('user_id', user.id).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Solo un administrador puede enviar avisos.');

    if (body.action === 'test') {
      const notice = cleanNotice(body.notice);
      const { data: profile } = await admin.from('user_profiles').select('first_name').eq('user_id', user.id).maybeSingle();
      const { results: [r] } = await deliver(admin, notice, [{ userId: user.id, email: user.email ?? null, firstName: profile?.first_name || '' }], cleanChannels(body.channels));
      return json({ email: r.email, pushSent: r.pushSent, pushFailed: r.pushFailed });
    }

    if (body.action === 'start') {
      const notice = cleanNotice(body.notice);
      const target = await resolveTarget(admin, body.target);
      const channels = cleanChannels(body.channels);
      const { data: row, error } = await admin.from('notices').insert({
        kind: notice.kind, title: notice.title, body: notice.body,
        image_url: notice.imageUrl, link_url: notice.linkUrl, link_label: notice.linkLabel, created_by: user.id,
        audience: target.audience, target_user: target.userId, target_group: target.groupId, target_label: target.label, channels,
      }).select('id').single();
      if (error || !row) throw new Error('No se pudo guardar el aviso.');
      const { data: total, error: snapError } = await admin.rpc('notice_snapshot_recipients', { target_notice: row.id });
      if (snapError) throw new Error('No se pudo preparar la lista de destinatarios.');
      if (!total) await admin.from('notices').update({ finished_at: new Date().toISOString() }).eq('id', row.id);
      return json({ noticeId: row.id, total: total || 0 });
    }

    if (body.action === 'continue') {
      const noticeId = body.noticeId;
      if (typeof noticeId !== 'string') throw new Error('Falta el aviso.');
      const { data: n } = await admin.from('notices').select('kind, title, body, image_url, link_url, link_label, channels').eq('id', noticeId).maybeSingle();
      if (!n) throw new Error('Ese aviso no existe.');
      const notice: Notice = { kind: n.kind, title: n.title, body: n.body, imageUrl: n.image_url, linkUrl: n.link_url, linkLabel: n.link_label };
      const { data: batch, error } = await admin.rpc('notice_claim_batch', { target_notice: noticeId, batch_size: BATCH_SIZE });
      if (error) throw new Error('No se pudo seguir con el envío.');
      const { results } = await deliver(admin, notice, (batch || []).map((b: any) => ({
        userId: b.user_id, email: b.email, firstName: b.first_name, token: b.unsubscribe_token,
      })), cleanChannels(n.channels));
      for (const r of results) {
        await admin.from('notice_deliveries')
          .update({ email_status: r.email, push_sent: r.pushSent, push_failed: r.pushFailed, done: true })
          .eq('notice_id', noticeId).eq('user_id', r.userId);
      }
      const status = await progress(admin, noticeId);
      if (status.remaining === 0) {
        await admin.from('notices').update({ finished_at: new Date().toISOString() }).eq('id', noticeId).is('finished_at', null);
      }
      return json(status);
    }

    throw new Error('Acción desconocida.');
  } catch (err: any) {
    return json({ error: err?.message || 'Error inesperado' }, 400);
  }
});
