import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { NoticeAdapter, NoticePerson } from '../../infrastructure/NoticeAdapter';

const notices = new NoticeAdapter();

/** Lo que ha aceptado cada persona, en pequeño al lado de su nombre. */
export function PersonTags({ person }: { person: NoticePerson }) {
  return (
    <span className="notice-person-tags">
      {person.club && <span>Avisos</span>}
      {person.offers && <span>Ofertas</span>}
      {!person.club && !person.offers && <span className="off">Sin consentimiento</span>}
    </span>
  );
}

/**
 * Buscador de personas por nombre o email. Solo salen quienes han aceptado recibir algún
 * tipo de aviso en «Mi cuenta».
 */
export function NoticePersonSearch({ onPick, exclude, placeholder }: {
  onPick: (person: NoticePerson) => void;
  /** user_id que no deben salir (p. ej. los que ya están en el grupo) */
  exclude?: Set<string>;
  placeholder?: string;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<NoticePerson[]>([]);
  const [error, setError] = useState('');
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let stale = false;
    const t = setTimeout(() => {
      notices.searchPeople(query)
        .then(r => { if (!stale) { setResults(r); setError(''); } })
        .catch(e => { if (!stale) setError(e.message); });
    }, 250);
    return () => { stale = true; clearTimeout(t); };
  }, [query, open]);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const shown = results.filter(p => !exclude?.has(p.userId));

  return (
    <div className="notice-person-search" ref={box}>
      <div className="notice-person-input">
        <Search size={15} />
        <input
          value={query}
          onChange={e => { setQuery(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}
          placeholder={placeholder || 'Busca por nombre o email'}
          aria-label="Buscar persona"
        />
      </div>
      {open && (
        <ul className="notice-person-results" role="listbox">
          {error ? <li className="notice-person-empty">{error}</li>
            : shown.length === 0 ? <li className="notice-person-empty">
              {query.trim() ? 'Nadie con ese nombre o email ha aceptado recibir avisos.' : 'Todavía nadie ha aceptado recibir avisos.'}
            </li>
            : shown.map(p => (
              <li key={p.userId}>
                <button type="button" role="option" aria-selected={false}
                  onClick={() => { onPick(p); setOpen(false); setQuery(''); }}>
                  <span className="notice-person-name">{p.name || p.email}</span>
                  {p.name && <span className="notice-person-email">{p.email}</span>}
                  <PersonTags person={p} />
                </button>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}
