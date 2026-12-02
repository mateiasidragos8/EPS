// Regulile portofelului cashless (brățara), într-un singur loc: aceleași valori apar în aplicație,
// la checkout și în Regulament (T&C), deci nu pot rămâne desincronizate.
//
// Soldul rămas se returnează automat după festival. Suma minimă returnată este egală cu taxa pe care
// procesatorul de plăți o percepe pentru o rambursare: sub acest prag, rambursarea ar costa mai mult decât
// valoarea returnată. Soldurile mai mici rămân în cont pentru evenimentele următoare. NIBIRU nu adaugă comision.
import { store } from './store.js';
import { getWallet, walletTx, notify } from './orders.js';

/** Taxa procesatorului pentru o rambursare, în RON. Valoare-exemplu: setează valoarea reală din contract. */
export const CARD_REFUND_FEE = Math.max(0, Number(process.env.CARD_REFUND_FEE ?? 2));

export const REFUND_POLICY = {
  minimum: CARD_REFUND_FEE, // suma minimă returnată = taxa procesatorului
  processorFee: CARD_REFUND_FEE,
  nibiruFee: 0, // NIBIRU nu percepe comision la retur
  delayDays: 1, // returul pornește a doua zi după ultimul festival
  method: 'pe cardul folosit la încărcare',
  belowMinimum: 'rămâne în cont și poate fi folosit la evenimentele NIBIRU următoare',
  termsSection: '/legal/regulament#cashless',
};

/** Returnează soldul integral dacă atinge pragul minim. Întoarce suma returnată (0 dacă e sub prag). */
export function refundWallet(w, reason = 'Retur automat după festival') {
  if (w.balance <= 0) return 0;
  const userId = w.id.startsWith('email:') ? null : w.id;
  if (w.balance < REFUND_POLICY.minimum) {
    if (!w.belowMinimumNotified) {
      notify({ userId, email: w.email }, 'Soldul rămâne în cont', `Ai ${w.balance} RON pe brățară, sub pragul minim de retur de ${REFUND_POLICY.minimum} RON (taxa procesatorului de plăți pentru o rambursare). Suma ${REFUND_POLICY.belowMinimum}.`, '/wallet');
      w.belowMinimumNotified = true;
      store.touch();
    }
    return 0;
  }
  const amount = w.balance;
  walletTx(w, 'refund', amount, `${reason} — fără comision NIBIRU`);
  w.belowMinimumNotified = false;
  notify({ userId, email: w.email }, 'Ți-am returnat banii de pe brățară', `${amount} RON ajung pe card în 1–3 zile lucrătoare. Fără comision NIBIRU.`, '/wallet');
  return amount;
}

export { getWallet };
