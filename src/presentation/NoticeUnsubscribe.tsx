import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { NoticeAdapter } from '../infrastructure/NoticeAdapter';
import { clubLogoUrl } from '../utils/media';
import './NotFound.css';

const notices = new NoticeAdapter();

/** Baja de los avisos desde el enlace del email: /avisos/baja?t=<token>&tipo=club|ofertas */
export function NoticeUnsubscribe() {
  const params = new URLSearchParams(useLocation().search);
  const token = params.get('t') || '';
  const kind = params.get('tipo') === 'ofertas' ? 'offer' : 'club';
  const what = kind === 'club' ? 'los avisos del club' : 'las ofertas de los patrocinadores';
  const [state, setState] = useState<'working' | 'done' | 'invalid' | 'error'>('working');

  useEffect(() => {
    if (!/^[0-9a-f-]{36}$/i.test(token)) { setState('invalid'); return; }
    notices.unsubscribe(token, kind).then(ok => setState(ok ? 'done' : 'invalid')).catch(() => setState('error'));
  }, [token, kind]);

  return (
    <div className="not-found">
      <img src={clubLogoUrl} alt="" className="not-found-logo" />
      <h1 style={{ fontSize: '2rem' }}>{state === 'done' ? 'Baja hecha' : state === 'working' ? 'Un momento…' : 'No se pudo dar de baja'}</h1>
      <p>
        {state === 'done' && `Ya no recibirás ${what}. Si cambias de idea, puedes volver a activarlos en «Mi cuenta».`}
        {state === 'invalid' && 'El enlace no es válido. Puedes quitar los avisos desde «Mi cuenta», en la web.'}
        {state === 'error' && 'Ha habido un problema. Inténtalo otra vez en un rato o quítalos desde «Mi cuenta».'}
      </p>
      <Link to="/" className="btn-primary">Ir a la web</Link>
    </div>
  );
}
