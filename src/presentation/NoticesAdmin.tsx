import { useEffect, useRef, useState } from 'react';
import { Bell, Mail, Send, Save, Trash2, FlaskConical, X } from 'lucide-react';
import {
  NoticeAdapter, NoticeAudience, NoticeChannels, NoticeDraft, NoticeGroup, NoticeKind, NoticePerson, NoticeReach, NoticeTarget, NoticeTemplate, SentNotice,
} from '../infrastructure/NoticeAdapter';
import { NoticePersonSearch, PersonTags } from './components/NoticePersonSearch';
import { NoticeGroups } from './NoticeGroups';
import { ImageField } from './components/ImageField';
import { ConfirmModal } from './components/ConfirmModal';
import { RichText } from './components/RichText';
import { clubLogoUrl, resolveImageUrl } from '../utils/media';
import './components/Modal.css';
import './NoticesAdmin.css';

const notices = new NoticeAdapter();

const EMPTY: NoticeDraft = { kind: 'club', title: '', body: '', imageUrl: '', linkUrl: '', linkLabel: '' };

const KIND_LABEL: Record<NoticeKind, string> = { club: 'Aviso del club', offer: 'Oferta de patrocinador' };
const KIND_CONSENT: Record<NoticeKind, string> = { club: 'avisos del club', offer: 'ofertas de patrocinadores' };

type TargetType = NoticeTarget['type'];
const TARGET_LABEL: Record<TargetType, string> = { all: 'Todos', user: 'Una persona', group: 'Un grupo' };

const CHANNEL_LABEL: Record<NoticeChannels, string> = { both: 'Email y notificación', email: 'Solo email', push: 'Solo notificación' };

const people = (n: number) => `${n} ${n === 1 ? 'persona' : 'personas'}`;

const sameDraft = (a: NoticeDraft, b: NoticeDraft) =>
  (Object.keys(EMPTY) as (keyof NoticeDraft)[]).every(k => a[k].trim() === b[k].trim());

/** El aviso tal como se verá, con un nombre de ejemplo donde ponga {nombre}. */
const sample = (text: string) => text.replace(/\{\s*nombre\s*\}/gi, 'María');
const pushText = (text: string) => {
  const t = sample(text).replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\s+/g, ' ').trim();
  return t.length > 180 ? t.slice(0, 177).trimEnd() + '…' : t;
};

const dateTime = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Pestaña «Avisos» del panel: escribir, probar y enviar avisos a las familias. */
export function NoticesAdmin() {
  const [draft, setDraft] = useState<NoticeDraft>(EMPTY);
  const [templates, setTemplates] = useState<NoticeTemplate[]>([]);
  const [template, setTemplate] = useState<NoticeTemplate | null>(null);
  const [templateName, setTemplateName] = useState('');
  const [audience, setAudience] = useState<NoticeAudience | null>(null);
  const [sent, setSent] = useState<SentNotice[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmSend, setConfirmSend] = useState(false);
  const [deleteTemplate, setDeleteTemplate] = useState<NoticeTemplate | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [targetType, setTargetType] = useState<TargetType>('all');
  const [person, setPerson] = useState<NoticePerson | null>(null);
  const [groups, setGroups] = useState<NoticeGroup[]>([]);
  const [groupId, setGroupId] = useState('');
  const [channels, setChannels] = useState<NoticeChannels>('both');
  const [reach, setReach] = useState<NoticeReach | null>(null);
  const [reachKey, setReachKey] = useState(0);
  const cancelled = useRef(false);

  const loadGroups = () => notices.listGroups().then(list => {
    setGroups(list);
    setGroupId(id => (list.some(g => g.id === id) ? id : ''));
  }).catch(() => {});

  const reload = () => {
    notices.listTemplates().then(setTemplates).catch(() => setError('No se pudieron cargar las plantillas.'));
    notices.audience().then(setAudience).catch(() => {});
    notices.listSent().then(setSent).catch(() => {});
    loadGroups();
  };
  useEffect(() => {
    reload();
    return () => { cancelled.current = true; };
  }, []);

  const set = <K extends keyof NoticeDraft>(key: K, value: NoticeDraft[K]) => {
    setDraft(prev => ({ ...prev, [key]: value }));
    setMessage(''); setError('');
  };

  const applyTemplate = (id: string) => {
    const t = templates.find(x => x.id === id) || null;
    setTemplate(t);
    setTemplateName(t?.name || '');
    if (t) setDraft({ kind: t.kind, title: t.title, body: t.body, imageUrl: t.imageUrl, linkUrl: t.linkUrl, linkLabel: t.linkLabel });
    setMessage(''); setError('');
  };

  const check = (): string => {
    if (!draft.title.trim()) return 'Escribe el título.';
    if (!draft.body.trim()) return 'Escribe el texto.';
    if (draft.linkUrl.trim() && !/^(https:\/\/|\/)\S*$/.test(draft.linkUrl.trim())) return 'El enlace tiene que empezar por https:// o por / (una página de la web, p. ej. /market).';
    return '';
  };

  const saveTemplate = async (asNew: boolean) => {
    const name = templateName.trim();
    if (!name) { setError('Ponle un nombre a la plantilla.'); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      await notices.saveTemplate(name, draft, asNew ? undefined : template?.id);
      const list = await notices.listTemplates();
      setTemplates(list);
      const saved = list.find(t => t.name === name && sameDraft(t, draft)) || null;
      setTemplate(saved);
      setMessage(asNew || !template ? `Plantilla «${name}» guardada.` : `Plantilla «${name}» actualizada.`);
    } catch (e: any) {
      setError(e.message);
    }
    setBusy(false);
  };

  const sendTest = async () => {
    const problem = check();
    if (problem) { setError(problem); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      const r = await notices.sendTest(draft, channels);
      const parts = [
        r.email === 'sent' ? 'el email a tu correo' : null,
        r.pushSent ? (r.pushSent === 1 ? 'la notificación a tu móvil' : `la notificación a tus ${r.pushSent} dispositivos`) : null,
      ].filter(Boolean);
      if (r.email === 'failed') setError('No se pudo mandar el email de prueba. Revisa el correo del club en Supabase.');
      if (parts.length) {
        setMessage(`Prueba enviada: ${parts.join(' y ')}.${!r.pushSent && channels !== 'email' ? ' Para ver también la notificación, actívala en «Mi cuenta» en tu móvil.' : ''}`);
      } else if (channels === 'push') {
        setError('No se envió nada: activa las notificaciones en «Mi cuenta» desde tu móvil para recibir la prueba.');
      } else {
        setMessage('No se envió nada: revisa el correo del club.');
      }
    } catch (e: any) {
      setError(e.message);
    }
    setBusy(false);
  };

  const target: NoticeTarget | null =
    targetType === 'all' ? { type: 'all' }
      : targetType === 'user' ? (person ? { type: 'user', id: person.userId } : null)
        : (groupId ? { type: 'group', id: groupId } : null);

  // A cuántos llegaría con lo elegido (se recalcula al cambiar tipo, destinatarios o grupos)
  const targetKey = target ? `${target.type}:${'id' in target ? target.id : ''}` : '';
  useEffect(() => {
    setReach(null);
    if (!target) return;
    let stale = false;
    notices.reach(draft.kind, target).then(r => { if (!stale) setReach(r); }).catch(() => {});
    return () => { stale = true; };
  }, [draft.kind, targetKey, reachKey]);

  const send = async () => {
    if (!target) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const { noticeId, total } = await notices.start(draft, target, channels);
      if (total === 0) {
        setMessage(`No se envió: nadie de los elegidos ha aceptado recibir ${KIND_CONSENT[draft.kind]}.`);
      } else {
        await keepSending(noticeId, total);
      }
      setDraft(EMPTY); setTemplate(null); setTemplateName('');
    } catch (e: any) {
      setError(e.message);
    }
    setProgress(null);
    setBusy(false);
    reload();
  };

  /** Manda tanda a tanda hasta acabar (si se cierra la página, se sigue desde el historial). */
  const keepSending = async (noticeId: string, total: number) => {
    setProgress({ done: 0, total });
    for (let i = 0; i < 500 && !cancelled.current; i++) {
      const p = await notices.continueSending(noticeId);
      setProgress({ done: p.total - p.remaining, total: p.total });
      if (p.remaining === 0) {
        setMessage(`Aviso enviado: ${p.emailSent} ${p.emailSent === 1 ? 'email' : 'emails'} y ${p.pushSent} ${p.pushSent === 1 ? 'notificación' : 'notificaciones'}.` +
          (p.emailFailed ? ` ${p.emailFailed} ${p.emailFailed === 1 ? 'email no salió' : 'emails no salieron'}.` : ''));
        return;
      }
    }
  };

  const resume = async (n: SentNotice) => {
    setBusy(true); setError(''); setMessage('');
    try { await keepSending(n.id, n.total); } catch (e: any) { setError(e.message); }
    setProgress(null); setBusy(false); reload();
  };

  const changedFromTemplate = template && !sameDraft(template, draft);
  const group = groups.find(g => g.id === groupId);

  /** Cuántos lo recibirán (null = aún no se sabe o falta elegir) */
  const count: number | null = reach ? (channels === 'push' ? reach.withPush : reach.people) : null;
  const reachHint = !reach || reach.people === 0 ? ''
    : channels === 'email' ? `Llegará por email a ${people(reach.people)}.`
      : channels === 'push' ? `Llegará como notificación a ${people(reach.withPush)} (${reach.withPush === reach.people ? 'todos los elegidos la tienen activada' : `de ${reach.people}: el resto no la tiene activada en el móvil`}).`
        : `Llegará por email a ${people(reach.people)}${reach.withPush ? ` y, además, como notificación a ${reach.withPush} de ellas` : ' (ninguna tiene la notificación activada)'}.`;

  const sendLabel =
    targetType === 'user' ? (person ? `Enviar a ${person.name || person.email}` : 'Enviar')
      : targetType === 'group' ? (count !== null ? `Enviar al grupo (${people(count)})` : 'Enviar')
        : (count !== null ? `Enviar a todos (${people(count)})` : 'Enviar');

  const noOne =
    count !== 0 ? ''
      : channels === 'push' && reach && reach.people > 0
        ? `${targetType === 'user' ? `${person?.name || person?.email} no tiene` : 'Nadie de los elegidos tiene'} la notificación activada en el móvil. Envíalo por email.`
      : targetType === 'user' ? `${person?.name || person?.email} no ha aceptado recibir ${KIND_CONSENT[draft.kind]}.`
        : targetType === 'group' ? `Nadie de este grupo ha aceptado recibir ${KIND_CONSENT[draft.kind]}.`
          : `Todavía nadie ha aceptado recibir ${KIND_CONSENT[draft.kind]}.`;

  const confirmWho =
    targetType === 'user' ? (person?.name || person?.email || '')
      : targetType === 'group' ? `${people(count ?? 0)} del grupo «${group?.name}»`
        : `todos los que lo han aceptado (${people(count ?? 0)})`;

  return (
    <div className="notices-admin">
      <div className="notices-intro">
        <h3>Avisos a las familias</h3>
        <p>
          Llegan por email y como notificación en el móvil a quien los haya activado en «Mi cuenta».
          Las ofertas de patrocinadores solo llegan a quien haya aceptado recibirlas.
        </p>
        {audience && (
          <div className="notices-audience">
            <span><b>{audience.club.people}</b> reciben avisos del club ({audience.club.devices} móviles)</span>
            <span><b>{audience.offer.people}</b> reciben ofertas ({audience.offer.devices} móviles)</span>
          </div>
        )}
      </div>

      <div className="notices-grid">
        <form className="notices-form" onSubmit={e => { e.preventDefault(); const p = check(); if (p) setError(p); else setConfirmSend(true); }}>
          <div className="form-group">
            <label>Plantilla <span className="label-hint">(opcional)</span></label>
            <select value={template?.id || ''} onChange={e => applyTemplate(e.target.value)}>
              <option value="">Aviso nuevo, sin plantilla</option>
              {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>

          <div className="form-group">
            <label>Tipo</label>
            <div className="notices-kind" role="radiogroup">
              {(['club', 'offer'] as NoticeKind[]).map(k => (
                <button key={k} type="button" role="radio" aria-checked={draft.kind === k}
                  className={draft.kind === k ? 'active' : ''} onClick={() => set('kind', k)}>{KIND_LABEL[k]}</button>
              ))}
            </div>
          </div>

          <div className="form-group">
            <label>Título</label>
            <input value={draft.title} maxLength={120} onChange={e => set('title', e.target.value)} placeholder="Ej. Ya podéis pasar a por vuestro regalo de Navidad" />
          </div>
          <div className="form-group">
            <label>Texto</label>
            <textarea rows={7} value={draft.body} maxLength={4000} onChange={e => set('body', e.target.value)}
              placeholder={'Hola, {nombre}:\n\nEste sábado repartimos los regalos de Navidad en el pabellón...'} />
            <span className="label-hint">
              {'{nombre}'} pone el nombre de cada familia. Deja una línea en blanco entre párrafos.
              Enlaces: [texto](https://...) o [texto](/market).
            </span>
          </div>
          <ImageField label="Imagen" value={draft.imageUrl} onChange={v => set('imageUrl', v)} folder="news" preview={false} />
          <div className="form-row">
            <div className="form-group">
              <label>Botón: enlace <span className="label-hint">(opcional)</span></label>
              <input value={draft.linkUrl} onChange={e => set('linkUrl', e.target.value)} placeholder="https://... o /market" />
            </div>
            <div className="form-group">
              <label>Botón: texto</label>
              <input value={draft.linkLabel} maxLength={60} onChange={e => set('linkLabel', e.target.value)} placeholder="Ver más" />
            </div>
          </div>

          <div className="form-group notices-template-save">
            <label>Guardar como plantilla <span className="label-hint">(para reutilizarlo)</span></label>
            <div>
              <input value={templateName} maxLength={80} onChange={e => setTemplateName(e.target.value)} placeholder="Nombre, p. ej. Regalo de Navidad" />
              {template && <button type="button" className="btn-modal-cancel" disabled={busy || (!changedFromTemplate && templateName === template.name)} onClick={() => saveTemplate(false)}>
                <Save size={15} /> Actualizar</button>}
              <button type="button" className="btn-modal-cancel" disabled={busy} onClick={() => saveTemplate(true)}>
                <Save size={15} /> {template ? 'Guardar como nueva' : 'Guardar'}</button>
            </div>
          </div>

          <div className="form-group">
            <label>Para</label>
            <div className="notices-kind" role="radiogroup">
              {(['all', 'user', 'group'] as TargetType[]).map(t => (
                <button key={t} type="button" role="radio" aria-checked={targetType === t}
                  className={targetType === t ? 'active' : ''} onClick={() => { setTargetType(t); setError(''); }}>{TARGET_LABEL[t]}</button>
              ))}
            </div>
            {targetType === 'user' && (person ? (
              <div className="notices-chosen">
                <span className="notice-person-name">{person.name || person.email}</span>
                {person.name && <span className="notice-person-email">{person.email}</span>}
                <PersonTags person={person} />
                <button type="button" className="icon-button" title="Elegir a otra persona" onClick={() => setPerson(null)}><X size={15} /></button>
              </div>
            ) : <NoticePersonSearch onPick={setPerson} />)}
            {targetType === 'group' && (groups.length === 0
              ? <span className="label-hint">Todavía no hay grupos: créalos abajo, en «Grupos».</span>
              : (
                <select value={groupId} onChange={e => setGroupId(e.target.value)} aria-label="Grupo">
                  <option value="">Elige un grupo</option>
                  {groups.map(g => <option key={g.id} value={g.id}>{g.name} ({people(g.members)})</option>)}
                </select>
              ))}
          </div>

          <div className="form-group">
            <label>Por dónde</label>
            <div className="notices-kind" role="radiogroup">
              {(['both', 'email', 'push'] as NoticeChannels[]).map(c => (
                <button key={c} type="button" role="radio" aria-checked={channels === c}
                  className={channels === c ? 'active' : ''} onClick={() => { setChannels(c); setError(''); setMessage(''); }}>{CHANNEL_LABEL[c]}</button>
              ))}
            </div>
            {noOne ? <span className="label-hint notices-warn">{noOne}</span>
              : reachHint && <span className="label-hint notices-reach">{reachHint}</span>}
          </div>

          {error && <p className="modal-error">{error}</p>}
          {message && <p className="notices-ok">{message}</p>}
          {progress && <p className="notices-progress">Enviando… {progress.done} de {progress.total}. No cierres esta página.</p>}

          <div className="notices-actions">
            <button type="button" className="btn-modal-cancel" disabled={busy} onClick={sendTest}><FlaskConical size={16} /> Enviarme una prueba</button>
            <button type="submit" className="btn-modal-save" disabled={busy || !target || !count}>
              <Send size={16} /> {sendLabel}
            </button>
          </div>
        </form>

        <div className="notices-preview" aria-label="Vista previa">
          <h4>Así llegará</h4>
          {channels !== 'email' && <div className="notices-phone">
            <div className="notices-push">
              <img src={clubLogoUrl} alt="" />
              <div>
                <div className="notices-push-app"><Bell size={11} /> Uros de Rivas · ahora</div>
                <b>{draft.kind === 'offer' ? 'Oferta · ' : ''}{draft.title || 'Título del aviso'}</b>
                <p>{pushText(draft.body) || 'Texto del aviso'}</p>
              </div>
            </div>
          </div>}
          {channels !== 'push' && <div className="notices-email">
            <div className="notices-email-head"><Mail size={13} /> {draft.kind === 'offer' ? 'Oferta de un patrocinador: ' : ''}{draft.title || 'Título del aviso'}</div>
            <div className="notices-email-crest"><img src={clubLogoUrl} alt="" /><span>UROS DE RIVAS</span></div>
            <div className="notices-email-body">
              {draft.kind === 'offer' && <div className="notices-email-kind">Oferta de un patrocinador</div>}
              <h2>{draft.title || 'Título del aviso'}</h2>
              {draft.imageUrl && <img src={resolveImageUrl(draft.imageUrl)} alt="" className="notices-email-image" />}
              <RichText text={sample(draft.body) || 'Texto del aviso'} />
              {draft.linkUrl.trim() && <span className="notices-email-button">{draft.linkLabel.trim() || 'Ver más'}</span>}
              <p className="notices-email-foot">
                Te llega porque aceptaste recibir {draft.kind === 'club' ? 'avisos del club' : 'ofertas de los patrocinadores'}. <u>Darme de baja</u>
              </p>
            </div>
          </div>}
        </div>
      </div>

      {templates.length > 0 && (
        <section className="notices-section">
          <h4>Plantillas</h4>
          <ul className="notices-templates">
            {templates.map(t => (
              <li key={t.id}>
                <button type="button" className="link-button" onClick={() => applyTemplate(t.id)}>{t.name}</button>
                <span>{KIND_LABEL[t.kind]}</span>
                <button type="button" className="icon-button" title="Borrar plantilla" onClick={() => setDeleteTemplate(t)}><Trash2 size={15} /></button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <NoticeGroups groups={groups} onChanged={() => { loadGroups(); setReachKey(k => k + 1); }} />

      <section className="notices-section">
        <h4>Enviados</h4>
        {sent.length === 0 ? <p className="table-empty">Todavía no se ha enviado ningún aviso.</p> : (
          <div className="admin-table-container">
            <table className="admin-table">
              <thead><tr><th>Fecha</th><th>Tipo</th><th>Para</th><th>Título</th><th>Emails</th><th>Notificaciones</th><th></th></tr></thead>
              <tbody>
                {sent.map(n => (
                  <tr key={n.id}>
                    <td>{dateTime(n.createdAt)}</td>
                    <td>{KIND_LABEL[n.kind]}{n.channels !== 'both' && <span className="notices-channel">{CHANNEL_LABEL[n.channels]}</span>}</td>
                    <td>{n.targetLabel}</td>
                    <td>{n.title}</td>
                    <td>{n.emailSent} de {n.total}{n.emailFailed ? ` (${n.emailFailed} fallidos)` : ''}</td>
                    <td>{n.pushSent}</td>
                    <td>{n.remaining > 0 && <button type="button" className="btn-modal-cancel" disabled={busy} onClick={() => resume(n)}>Seguir enviando ({n.remaining})</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmModal
        isOpen={confirmSend}
        title="¿Enviar el aviso?"
        message={`Se enviará «${draft.title.trim()}» ${channels === 'email' ? 'por email' : channels === 'push' ? 'como notificación' : 'por email, y como notificación a quien la tenga activada,'} a ${confirmWho}. No se puede deshacer.`}
        onConfirm={send}
        onCancel={() => setConfirmSend(false)}
      />
      <ConfirmModal
        isOpen={!!deleteTemplate}
        title="¿Borrar la plantilla?"
        message={`Se borrará la plantilla «${deleteTemplate?.name}». Los avisos ya enviados no cambian.`}
        onConfirm={async () => {
          if (!deleteTemplate) return;
          try {
            await notices.deleteTemplate(deleteTemplate.id);
            if (template?.id === deleteTemplate.id) { setTemplate(null); setTemplateName(''); }
            reload();
          } catch (e: any) { setError(e.message); }
        }}
        onCancel={() => setDeleteTemplate(null)}
      />
    </div>
  );
}
