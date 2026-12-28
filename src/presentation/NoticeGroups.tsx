import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Trash2, X } from 'lucide-react';
import { NoticeAdapter, NoticeGroup, NoticePerson } from '../infrastructure/NoticeAdapter';
import { NoticePersonSearch, PersonTags } from './components/NoticePersonSearch';
import { ConfirmModal } from './components/ConfirmModal';

const notices = new NoticeAdapter();

/** Grupos para mandar un aviso solo a unos cuantos (p. ej. un equipo). */
export function NoticeGroups({ groups, onChanged }: { groups: NoticeGroup[]; onChanged: () => void }) {
  const [name, setName] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [members, setMembers] = useState<NoticePerson[]>([]);
  const [toDelete, setToDelete] = useState<NoticeGroup | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadMembers = (id: string) =>
    notices.groupMembers(id).then(setMembers).catch(e => setError(e.message));

  useEffect(() => {
    setMembers([]);
    if (openId) loadMembers(openId);
  }, [openId]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e: any) { setError(e.message); }
    setBusy(false);
  };

  const create = () => run(async () => {
    if (!name.trim()) { setError('Ponle un nombre al grupo.'); return; }
    const id = await notices.createGroup(name);
    setName('');
    setOpenId(id);
    onChanged();
  });

  const add = (p: NoticePerson) => run(async () => {
    if (!openId) return;
    await notices.addMember(openId, p.userId);
    await loadMembers(openId);
    onChanged();
  });

  const remove = (p: NoticePerson) => run(async () => {
    if (!openId) return;
    await notices.removeMember(openId, p.userId);
    await loadMembers(openId);
    onChanged();
  });

  return (
    <section className="notices-section">
      <h4>Grupos</h4>
      <p className="notices-section-hint">
        Para mandar un aviso solo a unos cuantos, por ejemplo a un equipo. Solo se puede añadir
        a quien haya aceptado recibir avisos en «Mi cuenta».
      </p>

      <form className="notices-group-create" onSubmit={e => { e.preventDefault(); create(); }}>
        <input value={name} maxLength={60} onChange={e => setName(e.target.value)} placeholder="Nombre, p. ej. Infantil A" aria-label="Nombre del grupo nuevo" />
        <button type="submit" className="btn-modal-cancel" disabled={busy}><Plus size={15} /> Crear grupo</button>
      </form>
      {error && <p className="modal-error">{error}</p>}

      {groups.length > 0 && (
        <ul className="notices-groups">
          {groups.map(g => {
            const open = openId === g.id;
            return (
              <li key={g.id} className={open ? 'open' : ''}>
                <div className="notices-group-row">
                  <button type="button" className="link-button" aria-expanded={open} onClick={() => setOpenId(open ? null : g.id)}>
                    {g.name} {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  </button>
                  <span>{g.members} {g.members === 1 ? 'persona' : 'personas'}</span>
                  <button type="button" className="icon-button" title="Borrar grupo" onClick={() => setToDelete(g)}><Trash2 size={15} /></button>
                </div>
                {open && (
                  <div className="notices-group-body">
                    <NoticePersonSearch onPick={add} exclude={new Set(members.map(m => m.userId))} placeholder="Añadir: busca por nombre o email" />
                    {members.length === 0 ? <p className="table-empty">Todavía no hay nadie en este grupo.</p> : (
                      <ul className="notices-members">
                        {members.map(m => (
                          <li key={m.userId}>
                            <span className="notice-person-name">{m.name || m.email}</span>
                            {m.name && <span className="notice-person-email">{m.email}</span>}
                            <PersonTags person={m} />
                            <button type="button" className="icon-button" title="Quitar del grupo" disabled={busy} onClick={() => remove(m)}><X size={15} /></button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmModal
        isOpen={!!toDelete}
        title="¿Borrar el grupo?"
        message={`Se borrará el grupo «${toDelete?.name}». Las personas no se borran ni dejan de recibir avisos, y los avisos ya enviados no cambian.`}
        onConfirm={() => run(async () => {
          if (!toDelete) return;
          await notices.deleteGroup(toDelete.id);
          if (openId === toDelete.id) setOpenId(null);
          onChanged();
        })}
        onCancel={() => setToDelete(null)}
      />
    </section>
  );
}
