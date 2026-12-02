// White label: magazinul unui organizator rulează pe subdomeniul nostru (galaxia.nibiru.ro) sau pe domeniul lui
// (bilete.festival.ro). Serverul știe ce domeniu aparține cui (GET /api/tenant, după Host), deci browserul
// nu ghicește din hostname. Pentru test local se poate forța cu ?tenant=galaxia (rămâne pe durata sesiunii).

/** Tenant forțat explicit (doar pentru test); altfel serverul îl deduce din domeniu. */
export function tenantSlug() {
  try {
    const q = new URLSearchParams(window.location.search).get('tenant');
    if (q !== null) {
      if (q) sessionStorage.setItem('nb_tenant', q);
      else sessionStorage.removeItem('nb_tenant');
    }
    return sessionStorage.getItem('nb_tenant');
  } catch {
    return null;
  }
}

/** Aplică paleta tenantului peste tokenii de design. */
export function applyTenantTheme(tenant) {
  const root = document.documentElement;
  if (!tenant) return;
  const [a, b, c] = tenant.palette;
  root.style.setProperty('--grad', `linear-gradient(110deg, ${a} 0%, ${b} 50%, ${c} 100%)`);
  root.style.setProperty('--pink', b);
  root.style.setProperty('--grad-soft', `linear-gradient(110deg, ${a}2e, ${b}29, ${c}2e)`);
  document.title = `${tenant.name} — bilete oficiale`;
}
