import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";
import { createMailer } from "../_shared/mail.ts";
import { cleanNotice, Notice, noticeMail, noticePushPayload } from "../_shared/notice.ts";

// Avisos a las familias (pestaña «Avisos» del panel, solo admin): un email a cada una y
// una notificación a cada móvil donde la haya activado.
//
//   { action: 'test', notice }        se lo manda solo a quien lo envía, para verlo antes
//   { action: 'start', notice }       guarda el aviso y la lista de destinatarios
//   { action: 'continue', noticeId }  manda la siguiente tanda; el panel repite hasta
//                                     que no queda nadie (así no se pasa del tiempo máximo
//                                     de una función ni del límite de envíos del correo)
//
// Secretos: SMTP_USER y SMTP_PASS (los de siempre) para el email, y para las notificaciones
// VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY (la pública también está en src/config.ts).
// Sin las claves VAPID se mandan solo los emails.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status });

/** Destinatarios por tanda: unos 15 emails caben de sobra en el tiempo de una llamada. */
const BATCH_SIZE = 15;

interface PushTarget { id: string; endpoint: string; p256dh: string; auth: string }

function pushSender() {
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY');
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY');
  if (!publicKey || !privateKey) return null;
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
): Promise<{ results: { userId: string; email: 'sent' | 'failed' | 'none'; pushSent: number; pushFailed: number }[] }> {
  const mailer = createMailer('main');
  const push = pushSender();
  const { data: subs } = push && people.length
    ? await admin.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').in('user_id', people.map(p => p.userId))
    : { data: [] };
  const gone: string[] = [];
  const results = [];
  try {
    for (const person of people) {
      let email: 'sent' | 'failed' | 'none' = 'none';
      if (person.email) {
        email = mailer && await mailer.send(noticeMail(notice, { email: person.email, firstName: person.firstName, unsubscribeToken: person.token }))
          ? 'sent' : 'failed';
      }
      let pushSent = 0, pushFailed = 0;
      if (push) {
        const payload = noticePushPayload(notice, person.firstName);
        for (const sub of (subs || []).filter((s: any) => s.user_id === person.userId)) {
          const r = await push(sub, payload);
          if (r === 'sent') pushSent++;
          else if (r === 'gone') gone.push(sub.id);
          else pushFailed++;
        }
      }
      results.push({ userId: person.userId, email, pushSent, pushFailed });
    }
  } finally {
    mailer?.close();
  }
  if (gone.length) await admin.from('push_subscriptions').delete().in('id', gone);
  return { results };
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
    if (!user) throw new Error('Inicia sesión otra vez para enviar avisos.');
    const { data: role } = await admin.from('user_roles').select('role').eq('user_id', user.id).eq('role', 'admin').maybeSingle();
    if (!role) throw new Error('Solo un administrador puede enviar avisos.');

    const body = await req.json();

    if (body.action === 'test') {
      const notice = cleanNotice(body.notice);
      const { data: profile } = await admin.from('user_profiles').select('first_name').eq('user_id', user.id).maybeSingle();
      const { results: [r] } = await deliver(admin, notice, [{ userId: user.id, email: user.email ?? null, firstName: profile?.first_name || '' }]);
      return json({ email: r.email, pushSent: r.pushSent, pushFailed: r.pushFailed, pushConfigured: !!pushSender() });
    }

    if (body.action === 'start') {
      const notice = cleanNotice(body.notice);
      const { data: row, error } = await admin.from('notices').insert({
        kind: notice.kind, title: notice.title, body: notice.body,
        image_url: notice.imageUrl, link_url: notice.linkUrl, link_label: notice.linkLabel, created_by: user.id,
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
      const { data: n } = await admin.from('notices').select('kind, title, body, image_url, link_url, link_label').eq('id', noticeId).maybeSingle();
      if (!n) throw new Error('Ese aviso no existe.');
      const notice: Notice = { kind: n.kind, title: n.title, body: n.body, imageUrl: n.image_url, linkUrl: n.link_url, linkLabel: n.link_label };
      const { data: batch, error } = await admin.rpc('notice_claim_batch', { target_notice: noticeId, batch_size: BATCH_SIZE });
      if (error) throw new Error('No se pudo seguir con el envío.');
      const { results } = await deliver(admin, notice, (batch || []).map((b: any) => ({
        userId: b.user_id, email: b.email, firstName: b.first_name, token: b.unsubscribe_token,
      })));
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
