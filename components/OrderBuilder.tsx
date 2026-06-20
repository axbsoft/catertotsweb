import React, { useMemo, useState } from 'react';
import { User, MenuItem, Role } from '../types';
import { formatDateKey, isItemSafe, portionPrice } from '../constants';
import { orderService } from '../services/orderService';
import { ensureConversation, sendStaffMessage } from '../services/chatService';
import { createNotification } from '../services/notificationService';

// One selectable menu item in the builder grid. Kept at module scope (not nested
// inside OrderBuilder) so it has a stable identity and React doesn't remount the
// whole grid on every keystroke/state change. Price + allergen conflict are passed
// in since they depend on the chosen student/portion.
const ItemTile: React.FC<{ item: MenuItem; selected: boolean; onClick: () => void; disabled?: boolean; price: number; conflict?: boolean; studentFirstName?: string }> = ({ item, selected, onClick, disabled, price, conflict, studentFirstName }) => (
  <button type="button" onClick={onClick} disabled={disabled} className={`text-left p-3 rounded-2xl border transition-all ${selected ? 'border-brand-green bg-emerald-50 ring-1 ring-emerald-200' : 'border-stone-100 bg-white hover:border-stone-300'} ${disabled ? 'opacity-40 cursor-not-allowed' : ''}`}>
    <div className="flex items-center justify-between gap-2">
      <span className="font-bold text-stone-800 text-sm truncate">{item.name}</span>
      <span className="text-xs font-black text-stone-500 shrink-0">${price.toFixed(2)}</span>
    </div>
    {conflict && <span className="text-[10px] font-black text-brand-red uppercase tracking-wide">⚠ Allergen for {studentFirstName}</span>}
  </button>
);

// Staff tool: assemble a small, locked "prepared for you" menu for one customer's
// student on a date (1–3 entrées, up to 2 sides, 1 drink, optional family tray). The
// parent then picks one entrée and pays. Works for any use case (allergy days, make-ups,
// "I forgot to order", special requests…), not just allergies.
const OrderBuilder: React.FC<{ users: User[]; menuItems: MenuItem[]; currentUser?: User }> = ({ users, menuItems, currentUser }) => {
  const [customerSearch, setCustomerSearch] = useState('');
  const [customer, setCustomer] = useState<User | null>(null);
  const [studentId, setStudentId] = useState('');
  const [date, setDate] = useState(formatDateKey(new Date()));
  const [entreeIds, setEntreeIds] = useState<string[]>([]);
  const [sideIds, setSideIds] = useState<string[]>([]);
  const [drinkId, setDrinkId] = useState('');
  const [familyTrayId, setFamilyTrayId] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const parents = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    return users
      .filter(u => u.role === Role.PARENT)
      .filter(u => !q || (u.name || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q))
      .slice(0, 20);
  }, [users, customerSearch]);

  const student = customer?.students?.find(s => s.id === studentId) || null;
  const portion = student?.portionSize || 'Regular';
  const byCat = (cat: string) => menuItems.filter(i => i.category === cat && !i.isEmergency);
  const priceOf = (i?: MenuItem) => i ? portionPrice(i, portion) : 0;
  const conflicts = (i: MenuItem) => student && (student.allergies || []).length > 0 && !isItemSafe(student.allergies || [], i);

  const toggle = (id: string, list: string[], setList: (v: string[]) => void, max: number) => {
    if (list.includes(id)) setList(list.filter(x => x !== id));
    else if (list.length < max) setList([...list, id]);
  };

  const findItem = (id: string) => menuItems.find(i => i.id === id);
  const estTotal = useMemo(() => {
    const entreeMax = Math.max(0, ...entreeIds.map(id => priceOf(findItem(id))));
    const sides = sideIds.reduce((s, id) => s + priceOf(findItem(id)), 0);
    const drink = drinkId ? priceOf(findItem(drinkId)) : 0;
    const tray = familyTrayId ? (findItem(familyTrayId)?.price || 0) : 0;
    return Math.round((entreeMax + sides + drink + tray) * 100) / 100;
  }, [entreeIds, sideIds, drinkId, familyTrayId, portion]);

  const canPublish = !!customer && !!student && !!date && entreeIds.length >= 1 && !publishing;

  const reset = () => { setStudentId(''); setEntreeIds([]); setSideIds([]); setDrinkId(''); setFamilyTrayId(''); };

  const publish = async () => {
    if (!canPublish || !customer || !student) return;
    setPublishing(true);
    setDone(null);
    try {
      await orderService.publishPreparedOrder({
        customerId: customer.id,
        studentId: student.id,
        schoolId: student.schoolId,
        date,
        offerEntreeIds: entreeIds,
        sideIds,
        drinkId: drinkId || undefined,
        familyTrayId: familyTrayId || undefined,
        portionSize: portion,
        estTotal,
        staff: { id: currentUser?.id || '', name: currentUser?.name },
      });
      const when = new Date(date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
      // Bell notification — tapping it deep-links into the curated day's add-to-bag page.
      try {
        await createNotification({
          userId: customer.id,
          type: 'order',
          title: `Prepared for ${student.name?.split(' ')[0] || 'your child'} · ${when}`,
          message: 'Our team set up a lunch for this day. Tap to pick the entrée and check out.',
          icon: '🍎',
          link: `prepared:${date}:${student.id}`,
        });
      } catch (e) { console.warn('prepared-order notification failed', e); }
      const msg = `Hi! We've prepared a lunch for ${student.name || 'your child'} on ${when}. Tap the card below to pick the entrée and check out. 🍎`;
      const card = {
        kind: 'prepared' as const,
        date,
        studentId: student.id,
        title: `Prepared for ${student.name?.split(' ')[0] || 'your child'}`,
        subtitle: when,
      };
      try { await ensureConversation(customer); await sendStaffMessage(customer.id, { id: currentUser?.id || '', name: currentUser?.name, avatar: currentUser?.photoURL }, msg, undefined, card); } catch (e) { console.warn('prepared-order chat note failed', e); }
      setDone(`Sent to ${customer.name || 'the customer'} for ${when}.`);
      reset();
    } catch (e) {
      console.warn('publish prepared order failed', e);
      alert('Could not publish that order. Please try again.');
    } finally {
      setPublishing(false);
    }
  };

  const studentFirstName = student?.name?.split(' ')[0];

  return (
    <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
      <div className="max-w-3xl space-y-6 pb-8">
        {/* 1. Customer */}
        <section>
          <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-2 block">1 · Customer</label>
          {customer ? (
            <div className="flex items-center justify-between bg-white border border-stone-200 rounded-2xl px-4 py-3">
              <div>
                <p className="font-black text-stone-800">{customer.name}</p>
                <p className="text-xs text-stone-400 font-medium">{customer.email}</p>
              </div>
              <button onClick={() => { setCustomer(null); reset(); }} className="text-[11px] font-black uppercase tracking-wide text-stone-400 hover:text-brand-red">Change</button>
            </div>
          ) : (
            <div>
              <input value={customerSearch} onChange={e => setCustomerSearch(e.target.value)} placeholder="Search a parent by name or email…" className="w-full bg-stone-50 border border-stone-200 rounded-2xl py-3 px-4 font-bold text-stone-800 focus:ring-2 focus:ring-emerald-200 outline-none" />
              {customerSearch.trim() && (
                <div className="mt-2 bg-white border border-stone-100 rounded-2xl overflow-hidden max-h-56 overflow-y-auto">
                  {parents.length === 0 && <p className="px-4 py-3 text-sm text-stone-400 font-medium">No parents found.</p>}
                  {parents.map(u => (
                    <button key={u.id} onClick={() => { setCustomer(u); setCustomerSearch(''); }} className="w-full text-left px-4 py-2.5 hover:bg-stone-50 border-b border-stone-50 flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-stone-100 text-stone-500 font-black flex items-center justify-center uppercase shrink-0">{(u.name || '?').charAt(0)}</div>
                      <div className="min-w-0"><p className="text-sm font-bold text-stone-700 truncate">{u.name || 'Parent'}</p><p className="text-xs text-stone-400 font-medium truncate">{u.email}</p></div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {customer && (
          <>
            {/* 2. Student + date */}
            <section className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-2 block">2 · Student</label>
                <div className="flex flex-wrap gap-2">
                  {(customer.students || []).length === 0 && <p className="text-sm text-stone-400 font-medium">No students on this account.</p>}
                  {(customer.students || []).map(s => (
                    <button key={s.id} onClick={() => setStudentId(s.id)} className={`px-3 py-2 rounded-xl text-sm font-bold border transition-all ${studentId === s.id ? 'border-brand-green bg-emerald-50 text-stone-800' : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300'}`}>
                      {s.name}{s.grade ? ` · ${s.grade}` : ''}{(s.allergies || []).length > 0 && <span className="text-brand-red"> ⚠</span>}
                    </button>
                  ))}
                </div>
                {student && (student.allergies || []).length > 0 && <p className="text-[11px] font-bold text-brand-red mt-2">Allergies: {student.allergies!.join(', ')}</p>}
              </div>
              <div>
                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-2 block">Date</label>
                <input type="date" value={date} onChange={e => setDate(e.target.value)} className="w-full bg-stone-50 border border-stone-200 rounded-2xl py-3 px-4 font-bold text-stone-800 focus:ring-2 focus:ring-emerald-200 outline-none" />
              </div>
            </section>

            {student && (
              <>
                {/* 3. Entrées (1–3) */}
                <section>
                  <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-2 block">3 · Entrée options <span className="text-stone-300 normal-case tracking-normal">(pick 1–3 · the parent chooses one)</span></label>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {byCat('entree').map(i => <ItemTile key={i.id} item={i} selected={entreeIds.includes(i.id)} disabled={!entreeIds.includes(i.id) && entreeIds.length >= 3} onClick={() => toggle(i.id, entreeIds, setEntreeIds, 3)} price={priceOf(i)} conflict={!!conflicts(i)} studentFirstName={studentFirstName} />)}
                  </div>
                </section>

                {/* 4. Sides (up to 2) */}
                <section>
                  <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-2 block">4 · Sides <span className="text-stone-300 normal-case tracking-normal">(up to 2 · included)</span></label>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {byCat('side').map(i => <ItemTile key={i.id} item={i} selected={sideIds.includes(i.id)} disabled={!sideIds.includes(i.id) && sideIds.length >= 2} onClick={() => toggle(i.id, sideIds, setSideIds, 2)} price={priceOf(i)} conflict={!!conflicts(i)} studentFirstName={studentFirstName} />)}
                  </div>
                </section>

                {/* 5. Drink */}
                <section>
                  <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-2 block">5 · Drink <span className="text-stone-300 normal-case tracking-normal">(included)</span></label>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {byCat('drink').map(i => <ItemTile key={i.id} item={i} selected={drinkId === i.id} onClick={() => setDrinkId(drinkId === i.id ? '' : i.id)} price={priceOf(i)} conflict={!!conflicts(i)} studentFirstName={studentFirstName} />)}
                  </div>
                </section>

                {/* 6. Family tray (optional) */}
                {byCat('family_tray').length > 0 && (
                  <section>
                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-2 block">6 · Family tray <span className="text-stone-300 normal-case tracking-normal">(optional · billable)</span></label>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {byCat('family_tray').map(i => <ItemTile key={i.id} item={i} selected={familyTrayId === i.id} onClick={() => setFamilyTrayId(familyTrayId === i.id ? '' : i.id)} price={priceOf(i)} conflict={!!conflicts(i)} studentFirstName={studentFirstName} />)}
                    </div>
                  </section>
                )}
              </>
            )}
          </>
        )}
      </div>

      {/* Sticky publish bar */}
      {customer && student && (
        <div className="sticky bottom-0 -mx-2 px-2 pt-3 pb-1 bg-gradient-to-t from-white via-white to-transparent">
          <div className="flex items-center justify-between gap-4 bg-white border border-stone-200 rounded-2xl px-4 py-3 shadow-lg">
            <div className="text-sm">
              {done
                ? <span className="font-black text-emerald-600">✓ {done}</span>
                : <span className="font-bold text-stone-500">{entreeIds.length} entrée{entreeIds.length !== 1 ? 's' : ''} · {sideIds.length} side{sideIds.length !== 1 ? 's' : ''}{drinkId ? ' · drink' : ''} · <span className="text-stone-800">est. ${estTotal.toFixed(2)}</span></span>}
            </div>
            <button onClick={publish} disabled={!canPublish} className="px-6 py-3 bg-brand-green text-white font-black uppercase tracking-widest rounded-xl text-xs hover:bg-brand-greenDark transition-colors disabled:opacity-40 disabled:cursor-not-allowed shadow-lg shadow-brand-green/20">{publishing ? 'Publishing…' : 'Publish & notify'}</button>
          </div>
        </div>
      )}
    </div>
  );
};

export default OrderBuilder;
