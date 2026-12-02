import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { storage } from '../lib/api.js';
import { track } from '../lib/track.js';

const CartContext = createContext(null);

const uid = () => Math.random().toString(36).slice(2, 10);

// Câmpurile pe care serverul le acceptă pentru fiecare tip de produs (restul sunt doar pentru afișare).
const SERVER_FIELDS = {
  event: ['slug', 'tierId', 'qty', 'date'],
  promenada: ['ticket', 'persons', 'dates', 'days'],
  addon: ['addonId', 'qty', 'date', 'size', 'amount'],
  experience: ['experienceId', 'date', 'slot', 'qty'],
  package: ['festivalSlug', 'tierId', 'origin', 'transport', 'accommodation', 'nights', 'persons'],
  seats: ['slug', 'seats', 'zones'],
};

/**
 * Coș unificat: bilete, Promenadă, extra-uri (parcare, transport, merch, cashless, pass), experiențe, pachete Journey.
 * Prețurile din client sunt orientative — serverul recalculează totul la checkout.
 */
export function CartProvider({ children }) {
  const [items, setItems] = useState(() => storage.get('nb_cart', []));
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef();

  useEffect(() => storage.set('nb_cart', items), [items]);

  const notify = useCallback((message, tone = 'ok') => {
    clearTimeout(toastTimer.current);
    setToast({ message, tone, id: uid() });
    toastTimer.current = setTimeout(() => setToast(null), 3200);
  }, []);

  const add = useCallback(
    (item, { open = true } = {}) => {
      setItems((prev) => {
        if (item.type === 'event' || (item.type === 'addon' && item.addonId !== 'wallet-topup')) {
          const key = (p) => [p.type, p.slug, p.tierId, p.addonId, p.date || null, p.size || null].join('|');
          const same = prev.find((p) => key(p) === key(item));
          if (same) return prev.map((p) => (p === same ? { ...p, qty: Math.min(10, p.qty + item.qty) } : p));
        }
        return [...prev, { ...item, id: uid() }];
      });
      if (open) setDrawerOpen(true);
      notify('Adăugat în coș');
      track('add_to_cart', { slug: item.slug || item.festivalSlug, value: item.total ?? (item.unitPrice || 0) * (item.qty || item.persons || 1) });
    },
    [notify]
  );

  const updateQty = useCallback((id, qty) => {
    setItems((prev) => prev.map((p) => (p.id === id ? { ...p, qty: Math.max(1, Math.min(10, qty)) } : p)));
  }, []);

  const remove = useCallback((id) => setItems((prev) => prev.filter((p) => p.id !== id)), []);
  const clear = useCallback(() => setItems([]), []);

  const value = useMemo(() => {
    const lineTotal = (i) => {
      if (i.type === 'promenada') return i.unitPrice * i.persons * i.days;
      if (i.type === 'package' || i.type === 'seats') return i.total;
      if (i.addonId === 'wallet-topup') return i.amount;
      return i.unitPrice * i.qty;
    };
    return {
      items,
      add,
      remove,
      clear,
      updateQty,
      lineTotal,
      count: items.reduce((s, i) => s + (i.type === 'promenada' ? i.persons : i.type === 'package' ? i.persons : i.addonId === 'wallet-topup' ? 1 : i.qty || 1), 0),
      subtotal: items.reduce((s, i) => s + lineTotal(i), 0),
      drawerOpen,
      setDrawerOpen,
      toast,
      notify,
      payload: items.map((i) => Object.fromEntries([['type', i.type], ...SERVER_FIELDS[i.type].filter((k) => i[k] !== undefined).map((k) => [k, i[k]])])),
    };
  }, [items, add, remove, clear, updateQty, drawerOpen, toast, notify]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export const useCart = () => useContext(CartContext);
