// Rând de tab-uri / chip-uri care nu încape pe lățime: se derulează cu rotița mouse-ului (și cu trackpad-ul
// sau degetul), are săgeți la margini pe desktop, marginile se estompează când mai e conținut ascuns, iar
// chip-ul activ e adus mereu în vizor.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export default function ScrollRow({ className = '', children }) {
  const ref = useRef(null);
  const active = useRef(null);
  const [edge, setEdge] = useState({ left: false, right: false });

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft < max - 2;
    setEdge((e) => (e.left === left && e.right === right ? e : { left, right }));
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    // rotița verticală derulează rândul pe orizontală; la capete, pagina se derulează normal
    const onWheel = (e) => {
      if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 0) return;
      const step = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? el.clientWidth : 1);
      const next = Math.max(0, Math.min(max, el.scrollLeft + step));
      if (Math.abs(next - el.scrollLeft) < 1) return;
      e.preventDefault();
      el.scrollLeft = next;
    };
    const ro = new ResizeObserver(update);
    ro.observe(el);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('scroll', update, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('scroll', update);
    };
  }, [update]);

  // după fiecare randare: margini actualizate + chip-ul activ (dacă s-a schimbat) adus în vizor
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const a = el.querySelector('.is-active');
    if (a && a !== active.current) {
      const first = active.current === null;
      active.current = a;
      const r = a.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      const pad = 48;
      const delta = r.left < b.left + pad ? r.left - b.left - pad : r.right > b.right - pad ? r.right - b.right + pad : 0;
      if (delta) el.scrollBy({ left: delta, behavior: first ? 'auto' : 'smooth' });
    }
    update();
  });

  const by = (dir) => ref.current?.scrollBy({ left: dir * Math.max(160, ref.current.clientWidth * 0.7), behavior: 'smooth' });

  return (
    <div className={`scroll-row ${edge.left ? 'has-left' : ''} ${edge.right ? 'has-right' : ''}`}>
      {edge.left && (
        <button type="button" className="scroll-row-btn is-left" onClick={() => by(-1)} tabIndex={-1} aria-hidden="true">
          <ChevronLeft size={18} />
        </button>
      )}
      <div ref={ref} className={`chips-scroll ${className}`}>
        {children}
      </div>
      {edge.right && (
        <button type="button" className="scroll-row-btn is-right" onClick={() => by(1)} tabIndex={-1} aria-hidden="true">
          <ChevronRight size={18} />
        </button>
      )}
    </div>
  );
}
