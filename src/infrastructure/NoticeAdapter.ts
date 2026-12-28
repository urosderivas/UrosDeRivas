import { supabase } from '../utils/supabase';

/** 'club' = avisos del club; 'offer' = ofertas de patrocinadores (consentimiento aparte) */
export type NoticeKind = 'club' | 'offer';

export interface NoticePreferences { club: boolean; offers: boolean }

export interface NoticeDraft {
  kind: NoticeKind;
  title: string;
  body: string;
  imageUrl: string;
  linkUrl: string;
  linkLabel: string;
}

export interface NoticeTemplate extends NoticeDraft { id: string; name: string }

/** Alguien a quien se le puede mandar un aviso (club / offers = lo que ha aceptado). */
export interface NoticePerson { userId: string; email: string; name: string; club: boolean; offers: boolean }

export interface NoticeGroup { id: string; name: string; members: number }

/** Por dónde va: email y notificación, solo email o solo notificación. */
export type NoticeChannels = 'both' | 'email' | 'push';

/** A cuántos llegaría (people) y cuántos de ellos tienen la notificación activada (withPush). */
export interface NoticeReach { people: number; withPush: number }

/** A quién va el aviso. Siempre solo a quien haya aceptado ese tipo de avisos. */
export type NoticeTarget = { type: 'all' } | { type: 'user'; id: string } | { type: 'group'; id: string };

/** ¿Recibe esta persona avisos de este tipo? */
export const accepts = (p: NoticePerson, kind: NoticeKind) => (kind === 'club' ? p.club : p.offers);

export interface SentNotice extends NoticeDraft {
  id: string;
  /** A quién se mandó: «Todos», «Grupo «Infantil A»» o el nombre de la persona */
  targetLabel: string;
  channels: NoticeChannels;
  createdAt: string;
  finished: boolean;
  total: number;
  remaining: number;
  emailSent: number;
  emailFailed: number;
  pushSent: number;
}

export interface NoticeAudience { club: { people: number; devices: number }; offer: { people: number; devices: number } }

export interface SendProgress { total: number; remaining: number; emailSent: number; emailFailed: number; pushSent: number; pushFailed: number }

/**
 * Estado de las notificaciones en este navegador:
 * - unsupported: el navegador no las admite
 * - ios-install: iPhone/iPad sin la web en la pantalla de inicio (allí solo funcionan instalada)
 * - denied: se bloquearon en el navegador (hay que permitirlas en sus ajustes)
 * - off / on
 */
export type PushState = 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on';

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;

const swUrl = () => `${import.meta.env.BASE_URL}sw.js`;

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64url + '='.repeat((4 - base64url.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), c => c.charCodeAt(0));
}

async function functionError(error: any, fallback: string): Promise<string> {
  try {
    const body = await error?.context?.json?.();
    if (typeof body?.error === 'string' && body.error) return body.error;
  } catch { /* sin JSON */ }
  return fallback;
}

async function callFunction<T>(body: Record<string, unknown>, fallback: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke('send-notice', { body });
  if (error) throw new Error(await functionError(error, fallback));
  return data as T;
}

const toDraft = (r: any): NoticeDraft => ({
  kind: r.kind, title: r.title || '', body: r.body || '',
  imageUrl: r.image_url || '', linkUrl: r.link_url || '', linkLabel: r.link_label || '',
});

const fromDraft = (d: NoticeDraft) => ({
  kind: d.kind, title: d.title.trim(), body: d.body.trim(),
  image_url: d.imageUrl.trim() || null, link_url: d.linkUrl.trim() || null, link_label: d.linkLabel.trim() || null,
});

const toPerson = (r: any): NoticePerson => ({ userId: r.user_id, email: r.email || '', name: r.full_name || '', club: !!r.club, offers: !!r.offers });

export class NoticeAdapter {
  // ---------- Cada familia (Mi cuenta) ----------

  async getPreferences(userId: string): Promise<NoticePreferences> {
    const { data, error } = await supabase.from('notice_preferences').select('club, offers').eq('user_id', userId).maybeSingle();
    if (error) throw error;
    return { club: !!data?.club, offers: !!data?.offers };
  }

  async savePreferences(userId: string, prefs: NoticePreferences): Promise<void> {
    const { data, error } = await supabase.from('notice_preferences').update(prefs).eq('user_id', userId).select('user_id');
    if (error) throw error;
    if (data.length > 0) return;
    const { error: insertError } = await supabase.from('notice_preferences').insert({ user_id: userId, ...prefs });
    if (insertError) throw insertError;
  }

  async pushState(): Promise<PushState> {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      return isIos() && !isStandalone() ? 'ios-install' : 'unsupported';
    }
    if (Notification.permission === 'denied') return 'denied';
    const reg = await navigator.serviceWorker.getRegistration(swUrl());
    const sub = await reg?.pushManager.getSubscription();
    return sub && Notification.permission === 'granted' ? 'on' : 'off';
  }

  /** Pide permiso, apunta este móvil y lo guarda en la cuenta. */
  async enablePush(): Promise<PushState> {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off';
    const reg = await navigator.serviceWorker.register(swUrl(), { scope: import.meta.env.BASE_URL });
    await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const { publicKey } = await callFunction<{ publicKey: string }>({ action: 'publicKey' }, 'No se pudieron activar las notificaciones.');
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
    }
    const json = sub.toJSON();
    const { error } = await supabase.rpc('save_push_subscription', {
      sub_endpoint: json.endpoint, sub_p256dh: json.keys?.p256dh, sub_auth: json.keys?.auth,
    });
    if (error) throw new Error('No se pudo guardar este móvil. Inténtalo otra vez.');
    return 'on';
  }

  async disablePush(): Promise<void> {
    const reg = await navigator.serviceWorker.getRegistration(swUrl());
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    await supabase.rpc('delete_push_subscription', { sub_endpoint: sub.endpoint });
    await sub.unsubscribe();
  }

  /** Baja desde el enlace del email (sin iniciar sesión). */
  async unsubscribe(token: string, kind: NoticeKind): Promise<boolean> {
    const { data, error } = await supabase.rpc('notice_unsubscribe', { token, kind });
    if (error) throw new Error('No se pudo completar la baja. Inténtalo otra vez.');
    return data === true;
  }

  // ---------- Panel (solo admin) ----------

  async audience(): Promise<NoticeAudience> {
    const { data, error } = await supabase.rpc('notice_audience');
    if (error) throw error;
    const out: NoticeAudience = { club: { people: 0, devices: 0 }, offer: { people: 0, devices: 0 } };
    for (const r of data || []) out[r.kind as NoticeKind] = { people: r.people, devices: r.devices };
    return out;
  }

  async listTemplates(): Promise<NoticeTemplate[]> {
    const { data, error } = await supabase.from('notice_templates').select('*').order('name');
    if (error) throw error;
    return (data || []).map(r => ({ id: r.id, name: r.name, ...toDraft(r) }));
  }

  async saveTemplate(name: string, draft: NoticeDraft, id?: string): Promise<void> {
    const row = { name: name.trim(), ...fromDraft(draft), updated_at: new Date().toISOString() };
    const { error } = id
      ? await supabase.from('notice_templates').update(row).eq('id', id)
      : await supabase.from('notice_templates').insert(row);
    if (error) throw new Error('No se pudo guardar la plantilla.');
  }

  async deleteTemplate(id: string): Promise<void> {
    const { error } = await supabase.from('notice_templates').delete().eq('id', id);
    if (error) throw new Error('No se pudo borrar la plantilla.');
  }

  async listSent(): Promise<SentNotice[]> {
    const { data, error } = await supabase.from('notices')
      .select('*, notice_deliveries(email_status, push_sent, done)')
      .order('created_at', { ascending: false }).limit(30);
    if (error) throw error;
    return (data || []).map((r: any) => {
      const d = r.notice_deliveries || [];
      return {
        id: r.id, ...toDraft(r), targetLabel: r.target_label || 'Todos', channels: r.channels || 'both', createdAt: r.created_at, finished: !!r.finished_at,
        total: d.length,
        remaining: d.filter((x: any) => !x.done).length,
        emailSent: d.filter((x: any) => x.email_status === 'sent').length,
        emailFailed: d.filter((x: any) => x.email_status === 'failed').length,
        pushSent: d.reduce((n: number, x: any) => n + x.push_sent, 0),
      };
    });
  }

  sendTest(draft: NoticeDraft, channels: NoticeChannels): Promise<{ email: 'sent' | 'failed' | 'none'; pushSent: number }> {
    return callFunction({ action: 'test', notice: draft, channels }, 'No se pudo enviar la prueba.');
  }

  start(draft: NoticeDraft, target: NoticeTarget, channels: NoticeChannels): Promise<{ noticeId: string; total: number }> {
    return callFunction({ action: 'start', notice: draft, target, channels }, 'No se pudo enviar el aviso.');
  }

  async reach(kind: NoticeKind, target: NoticeTarget): Promise<NoticeReach> {
    const { data, error } = await supabase.rpc('notice_reach', {
      notice_kind: kind, target_type: target.type, target_id: target.type === 'all' ? null : target.id,
    });
    if (error) throw error;
    const row = (data || [])[0];
    return { people: row?.people ?? 0, withPush: row?.with_push ?? 0 };
  }

  /** Quienes han aceptado algún tipo de aviso y cuyo nombre o email contiene el texto (máx. 20). */
  async searchPeople(search: string): Promise<NoticePerson[]> {
    const { data, error } = await supabase.rpc('notice_people', { search });
    if (error) throw new Error('No se pudo buscar.');
    return (data || []).map(toPerson);
  }

  async groupMembers(groupId: string): Promise<NoticePerson[]> {
    const { data, error } = await supabase.rpc('notice_people', { in_group: groupId });
    if (error) throw new Error('No se pudieron cargar los del grupo.');
    return (data || []).map(toPerson);
  }

  async listGroups(): Promise<NoticeGroup[]> {
    const { data, error } = await supabase.from('notice_groups').select('id, name, notice_group_members(count)').order('name');
    if (error) throw error;
    return (data || []).map((r: any) => ({ id: r.id, name: r.name, members: r.notice_group_members?.[0]?.count ?? 0 }));
  }

  async createGroup(name: string): Promise<string> {
    const { data, error } = await supabase.from('notice_groups').insert({ name: name.trim() }).select('id').single();
    if (error) throw new Error(error.code === '23505' ? 'Ya hay un grupo con ese nombre.' : 'No se pudo crear el grupo.');
    return data.id;
  }

  async deleteGroup(id: string): Promise<void> {
    const { error } = await supabase.from('notice_groups').delete().eq('id', id);
    if (error) throw new Error('No se pudo borrar el grupo.');
  }

  async addMember(groupId: string, userId: string): Promise<void> {
    const { error } = await supabase.from('notice_group_members').insert({ group_id: groupId, user_id: userId });
    if (error && error.code !== '23505') throw new Error('No se pudo añadir al grupo.');
  }

  async removeMember(groupId: string, userId: string): Promise<void> {
    const { error } = await supabase.from('notice_group_members').delete().eq('group_id', groupId).eq('user_id', userId);
    if (error) throw new Error('No se pudo quitar del grupo.');
  }

  continueSending(noticeId: string): Promise<SendProgress> {
    return callFunction({ action: 'continue', noticeId }, 'Se cortó el envío. Puedes seguir desde el historial.');
  }
}
