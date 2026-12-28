import { useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { NoticeAdapter, NoticePreferences, PushState } from '../../infrastructure/NoticeAdapter';

const notices = new NoticeAdapter();

const PUSH_HELP: Partial<Record<PushState, string>> = {
  unsupported: 'Este navegador no admite notificaciones. Te llegarán solo por email.',
  'ios-install': 'En iPhone las notificaciones solo funcionan con la web instalada: pulsa Compartir y «Añadir a pantalla de inicio», abre la web desde ese icono y vuelve aquí.',
  denied: 'Las notificaciones están bloqueadas para esta web. Permítelas en los ajustes del navegador y vuelve a intentarlo.',
};

/** «Mi cuenta»: qué avisos quiere recibir cada familia y en qué móviles. */
export function NoticePreferencesForm({ userId }: { userId: string }) {
  const [prefs, setPrefs] = useState<NoticePreferences | null>(null);
  const [push, setPush] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  useEffect(() => {
    notices.getPreferences(userId).then(setPrefs).catch(() => setError('No se pudieron cargar tus avisos.'));
    notices.pushState().then(setPush).catch(() => setPush('unsupported'));
  }, [userId]);

  const save = async (next: NoticePreferences, message: string) => {
    setBusy(true); setError(''); setSaved('');
    try {
      await notices.savePreferences(userId, next);
      setPrefs(next);
      setSaved(message);
    } catch {
      setError('No se pudo guardar. Inténtalo otra vez.');
    }
    setBusy(false);
  };

  const togglePush = async () => {
    if (!prefs) return;
    setBusy(true); setError(''); setSaved('');
    try {
      if (push === 'on') {
        await notices.disablePush();
        setPush('off');
        setSaved('Ya no recibirás notificaciones en este dispositivo.');
      } else {
        const state = await notices.enablePush();
        setPush(state);
        if (state === 'on') {
          // Quien activa las notificaciones quiere los avisos del club
          if (!prefs.club) await notices.savePreferences(userId, { ...prefs, club: true }).then(() => setPrefs({ ...prefs, club: true }));
          setSaved('Listo: los avisos te llegarán también como notificación en este dispositivo.');
        }
      }
    } catch (e: any) {
      setError(e.message || 'No se pudieron activar las notificaciones.');
    }
    setBusy(false);
  };

  if (!prefs) return error ? <p className="modal-error">{error}</p> : null;

  return (
    <section className="notice-prefs">
      <h3>Avisos del club</h3>
      <p className="account-intro">Te llegan por email y, si lo activas, como notificación en el móvil. Puedes quitarlos cuando quieras.</p>
      <label className="notice-check">
        <input type="checkbox" checked={prefs.club} disabled={busy}
          onChange={e => save({ ...prefs, club: e.target.checked }, e.target.checked ? 'Recibirás los avisos del club.' : 'Ya no recibirás avisos del club.')} />
        <span><b>Avisos del club</b><small>Horarios, entregas, novedades y avisos para las familias.</small></span>
      </label>
      <label className="notice-check">
        <input type="checkbox" checked={prefs.offers} disabled={busy}
          onChange={e => save({ ...prefs, offers: e.target.checked }, e.target.checked ? 'Recibirás las ofertas de los patrocinadores.' : 'Ya no recibirás ofertas de los patrocinadores.')} />
        <span><b>Ofertas de patrocinadores</b><small>Descuentos y promociones de las empresas que apoyan al club.</small></span>
      </label>

      {push && (
        <div className="notice-push">
          {push === 'on' || push === 'off' ? (
            <button type="button" className={push === 'on' ? 'btn-danger' : 'btn-modal-save'} onClick={togglePush} disabled={busy}>
              {push === 'on' ? <><BellOff size={16} /> Quitar las notificaciones de este dispositivo</> : <><Bell size={16} /> Activar notificaciones en este dispositivo</>}
            </button>
          ) : <p className="notice-push-help">{PUSH_HELP[push]}</p>}
        </div>
      )}
      {error && <p className="modal-error">{error}</p>}
      {saved && <p className="contact-saved">{saved}</p>}
    </section>
  );
}
