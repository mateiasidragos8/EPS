# NIBIRU — redesign + platformă de ticketing

Aplicație React (Vite) + Node.js (Express) care preia funcționalitățile site-ului nibiru.net, cu design nou, plus o platformă de ticketing „corectă”: coadă cu tragere la sorți, QR dinamic, revânzare oficială cu plafon, coș unificat, asistent AI și funcții de comunitate.

## Pornire

```bash
npm install          # server + client (npm workspaces)
npm run dev          # API pe http://localhost:4000 + frontend pe http://localhost:5173
npm run loadtest     # test de încărcare: 10.000 utilizatori, 5.000 bilete (serverul trebuie să ruleze)
```

Producție (un singur proces, serverul servește și frontend-ul):

```bash
npm run build
JWT_SECRET=... ADMIN_KEY=... npm start        # http://localhost:4000
```

### Variabile de mediu (server)

| Variabilă | Rol | Implicit |
|---|---|---|
| `JWT_SECRET` | semnarea sesiunilor | valoare de dev (schimb-o!) |
| `ADMIN_KEY` | panoul organizatorului `/admin` și scannerul `/scanner` | `nibiru-admin` |
| `ANTHROPIC_API_KEY` | asistentul AI complet (Claude). Fără ea, asistentul rulează în „mod simplu” pe reguli, fără costuri | — |
| `QR_REVEAL_HOURS` | cu câte ore înainte de eveniment apare QR-ul | `48` |
| `CARD_REFUND_FEE` | taxa procesatorului pentru o rambursare (RON) = suma minimă returnată din portofelul cashless; apare automat în aplicație și în Regulament | `2` (exemplu) |
| `BASE_DOMAIN` | domeniul pe care primesc subdomenii magazinele white label | `nibiru.ro` |
| `TENANT_CNAME_TARGET` | ținta CNAME pentru domeniile proprii ale organizatorilor | `tenants.<BASE_DOMAIN>` |
| `INCASAM_URL` | adresa Încasăm propusă implicit în Panou → Facturare (fiecare firmă o poate schimba) | `https://incasam.ro` |
| `APP_URL` | adresa publică a site-ului, folosită în linkurile din campanii, coș abandonat și dezabonare | `http://localhost:5173` |
| `PAYOUT_MODE` | `simulated` (demo: transferurile se confirmă singure) sau `export` (fișier CSV pentru internet banking + confirmare manuală) | `simulated` |
| `DB_MEMORY=1` | fără scriere pe disc (pentru teste de încărcare) | — |
| `SEED_DROPS=0`, `SEED_DEMO=0` | dezactivează drop-urile / datele demo | active |
| `APPLE_PASS_*`, `GOOGLE_WALLET_*` | Apple / Google Wallet (vezi „De știut”) | — |

## Ce conține

**Site-ul (redesign):** bilete și calendar, festivaluri cu recap 2026, Promenada cu prețuri pe faze, hartă interactivă, locații, FAQ, cum ajungi, noutăți, despre, cariere, contact, checkout cu timer de 5 minute, cont.

**Platforma (`/platforma` le adună pe toate):**

| # | Funcție | Unde |
|---|---|---|
| 1 | **QR dinamic** — TOTP la 15 s, calculat local (merge offline), vizibil doar cu 48h înainte; screenshot-urile expiră | `/profil`, `/scanner` |
| 2 | **Revânzare oficială** — plafon nominal + 10%, biletul vechi se anulează, se emite unul nou | `/revanzare` |
| 3 | **Listă de așteptare** — la sold-out, primul din listă cumpără automat (card salvat) sau primește rezervare 15 min | pagina evenimentului |
| 4 | **Presale cu înscriere + tragere la sorți** — poziție afișată, refresh = re-tragere doar în spatele poziției | `/presale`, `/drop/:id` |
| 5 | **Community early access** — participanți 2026 (import), newsletter, Annual Pass | `/presale` |
| 6 | **Coș unificat** — bilet, cashless, parcare, shuttle, merch, pass anual, experiențe, pachete | `/extra` |
| 7 | **Cashless cu retur automat** — după festival, integral, fără comision NIBIRU; prag minim = taxa procesatorului (`CARD_REFUND_FEE`), sub prag soldul rămâne în cont; regula e în Regulament (`/legal/regulament#cashless`) | `/wallet` |
| 8 | **Offline** — PWA + bilete salvate pe telefon; Apple/Google Wallet pregătite (necesită certificate) | `/profil` |
| 9 | **Pass viu** — după scanare: aftermovie, coduri de reducere, prioritate la presale, badge-uri | `/profil` |
| 10 | **Găsește-ți prietenul** — locație partajată temporar, busolă, distanță, „flare” | `/prieteni` |
| 11 | **Fan Ambassador Network** — link personal `?ref=`, 5% comision, clasament, retragere fără minim | `/ambasador` |
| 12 | **White label** — fiecare magazin are subdomeniul nostru (`galaxia.nibiru.ro`) și, opțional, domeniul organizatorului (`bilete.festival.ro`), verificat prin DNS (TXT) și cu SSL automat. Local: `galaxia.localhost:5173` sau `?tenant=galaxia` | `/admin` → White label |
| 13 | **Bring the Artist** — voturi + rezervări condiționate, insight pe orașe pentru organizatori | `/bring-the-artist` |
| 14, 18 | **Asistent AI / Festival Copilot** — „ce e azi în Craiova?” → „ia-mi 2 bilete” → confirmi din telefon | `/asistent` + butonul „Întreabă” |
| 15 | **15 minute** să cumperi după ce intri, apoi locul trece mai departe | `/drop/:id` |
| 16 | **Pachete Journey** — bilet + transport din 9 orașe + cazare, −5% | `/pachete` |
| 17 | **Experiențe exclusive** — Sky Restaurant la 45 m, Chef's Table, backstage tour | `/experiente` |
| 19 | **Squad Mode** — preferințe private, plan optim, plată individuală; locuri alăturate pe bugete diferite; generator de program | `/squad`, pagina festivalului |
| 20 | **Social Discovery** — profil opt-in, potriviri, conexiuni, comunități tot anul | `/comunitate` |
| 21 | **Memory Capsule** — povestea festivalului + card 1080×1920 generat în browser (fără cost AI) | `/amintiri` |

**Pentru organizatori (orice organizator, nu doar NIBIRU):**

| Funcție | Unde |
|---|---|
| **Organizator nou în 10 minute** — cont propriu, ghid în 5 pași (magazin pe subdomeniu → eveniment → bilete pe categorii sau locuri numerotate → IBAN + Încasăm → publicare), apoi portal cu evenimente, vânzări, plăți, facturare și echipă (proprietar / manager / casier). Evenimentele apar în magazinul organizatorului și, dacă vrea, în catalogul NIBIRU | `/organizator/nou`, `/organizator` |
| **Casa de bilete pe telefon** — tură cu fond de numerar, vânzare cu Tap to Pay, numerar (cu rest) sau terminal, același stoc ca online, bilet tipărit (QR static, o intrare) sau link pe SMS / email (QR dinamic, fără cont), raport de închidere cu diferența de casă | `/organizator/casa` |
| **Upgrade după cumpărare** — trasee între categorii (ex. General → VIP, cu taxă), mutare pe un loc mai bun la evenimentele cu hartă, licitație pentru ultimele locuri (plătesc doar câștigătorii, cu cardul salvat), notificări când se eliberează locuri | portal → eveniment → Upgrade-uri; în cont: butonul „Upgrade” |
| **Anulare / amânare cu un click** — rambursare automată sau la alegerea clientului (bani înapoi, voucher cu bonus, păstrează biletul la data nouă), storno în Încasăm, stocul / locurile eliberate, registrul organizatorului corectat, email + notificare către fiecare client | portal → eveniment → Anulare / amânare; clientul: `/anulare/<link>` |
| **Facturare automată prin Încasăm + e-Factura** — la fiecare comandă plătită: client (persoană fizică sau firmă după CUI, cu date ANAF), factură, încasare cu cardul, trimitere în SPV, email opțional. Fiecare organizator white label își conectează propriul cont, deci facturile ies pe firma lui. Clientul vede factura în confirmarea comenzii și în cont | `/admin` → Facturare |
| **Editor de hărți de locuri** — secțiuni cu rânduri (mutare, rotire, duplicare), zone în picioare, scenă, categorii de preț „pictate” pe locuri, culoare, locuri accesibile și blocate, capacitate și încasări maxime calculate live, undo. Cumpărătorul alege locul pe hartă sau cere „cele mai bune N locuri alăturate” în bugetul lui | `/admin` → Hărți de locuri, pagina evenimentului |
| **Statistici în timp real** — încasări, comenzi, bilete, coș mediu, conversie, vizitatori activi, grafic pe ore/zile, pâlnie de cumpărare, canale, campanii, produse, orașe, coduri promo, vânzări live, prognoză de sold-out, intrări la porți (actualizare la 10 s, vedere tabel pentru fiecare grafic) | `/admin` → Statistici |
| **Încasări împărțite + plăți programate** — fiecare comandă plătită se împarte automat: netul la organizator, comisionul la platformă (procent + sumă fixă per bilet, configurabil per organizator), taxa cardului și comisionul ambasadorului. Banii organizatorului se eliberează după eveniment (+ N zile, opțional avans X% înainte) sau la N zile după vânzare și se plătesc zilnic/săptămânal/lunar prin transfer bancar, cu decont pe evenimente. Comisionul reținut se facturează automat organizatorului prin Încasăm | `/admin` → Decontări |
| **Acreditări** — staff, presă, voluntari, artiști, furnizori, securitate, medical; zone configurabile (backstage, media center, VIP, producție…); formular public de cerere, aprobare cu zone, import din Excel, revocare instantă; aceeași acreditare cu QR dinamic ca biletele, în contul persoanei; scannerul verifică zona și ține jurnalul de acces | `/acreditare`, `/admin` → Acreditări, `/scanner` |
| **Limbă și monedă** — interfață în română și engleză (detectată din browser, aleasă din antet), prețuri afișate în RON, EUR, USD, GBP, HUF, MDL sau UAH la cursul BNR al zilei; plata rămâne în RON | antet → glob |
| **Marketing** — coduri promoționale (procent/sumă, perioadă, limite, doar pe anumite evenimente), segmente din reguli cu previzualizare, campanii email/SMS/WhatsApp cu personalizare și atribuire automată a vânzărilor, recuperare coș abandonat cu cod unic, pixeli Meta/TikTok/GA4 + Meta Conversions API, dezabonare cu un click | `/admin` → Marketing |

Restul panoului (`/admin`, cheia `ADMIN_KEY`): vânzări, drop-uri live, cererea fanilor, white label, import participanți, retur cashless.

## Facturare prin Încasăm

Integrarea folosește serverul MCP al Încasăm (`POST {adresă}/api/mcp`, JSON-RPC, `Authorization: Bearer inc_…`), deci **nu cere nicio modificare în Încasăm**.

1. În Încasăm: **Setări → AI și MCP → Creează token**, cu permisiune de scriere.
2. În `/admin` → Facturare: alege firma (platforma sau un organizator), lipește tokenul, setează cotele de TVA și ce se face automat, apoi „Testează conexiunea” (afișează firma și CIF-ul citite din Încasăm).
3. De acum fiecare comandă plătită se facturează **în fundal**: plata nu așteaptă după Încasăm. Dacă Încasăm nu răspunde, comanda rămâne în coadă și se reîncearcă (10 s → 30 min, de cel mult 8 ori). Facturile cu eroare au buton „Reîncearcă”. Comenzile plătite înainte de conectare se pot factura cu „Facturează-le acum”.

De știut:
- Prețurile din magazin includ TVA; la Încasăm se trimite prețul fără TVA (`preț / (1 + cotă)`, 4 zecimale), iar Încasăm recalculează TVA-ul. Cotele implicite (21%) sunt doar un exemplu: verifică-le cu contabilul (biletele la spectacole pot avea cotă redusă). Pentru firme neplătitoare de TVA, debifează opțiunea.
- Codurile promoționale apar pe factură ca reducere procentuală pe linie. Creditul cashless nu se facturează la încărcare (se facturează consumul), dacă opțiunea e bifată.
- O factură consumă 3–5 apeluri din **limita zilnică MCP** a contului Încasăm. Pentru volume mari, administratorul platformei Încasăm poate mări limita contului (până la 100.000/zi). La depășire, facturile pleacă automat a doua zi.
- **Simulator:** opțiunea „Simulator (demo)” emite facturi de test local (serie NBT, cu pagină publică), fără cont Încasăm. Tokenul trebuie doar să înceapă cu `inc_`.

## Marketing, pixeli și GDPR

- Mesajele de marketing pleacă doar către cei care au bifat acordul la checkout sau sunt abonați la newsletter. Fiecare mesaj are link de dezabonare semnat (`/dezabonare/:token`). Mesajele despre comenzi (bilete, facturi) nu sunt afectate.
- În demo, emailurile, SMS-urile și mesajele WhatsApp sunt **simulate** (le vezi în Campanii → Mesaje). În producție trebuie conectat un furnizor (SMTP/SendGrid, un furnizor de SMS, WhatsApp Business API cu șabloane aprobate).
- Pixelii Meta/TikTok se încarcă doar cu acordul pentru cookie-uri de marketing, iar GA4 și statisticile proprii doar cu acordul pentru statistici. Evenimentul Purchase are `event_id` = id-ul comenzii, ca să nu se dubleze cu Conversions API.
- Conversia din Statistici se calculează doar pe vizitatorii care au acceptat statisticile. Comenzile celorlalți sunt numărate separat.

## Portalul organizatorului

- **Înscriere:** `/organizator/nou`, cu orice cont de client. Ghidul salvează ciorna în browser și validează fiecare pas (subdomeniu liber, date în viitor, IBAN cu cifra de control, token Încasăm). La final: magazinul pe `subdomeniu.nibiru.ro` (local: `?tenant=subdomeniu`), evenimentul publicat, contul de plată în verificare (plățile pornesc după ce platforma îl verifică în `/admin` → Decontări).
- **Roluri:** proprietar (tot, inclusiv IBAN și anulări), manager (evenimente, statistici, participanți, mesaje, coduri promo, upgrade-uri, casă), casier (doar casa), control acces (doar scannerul de la porți, fără date personale sau încasări). Echipa se invită după email; invitația se activează la prima autentificare. Schimbarea IBAN-ului sau a firmei cere o nouă verificare (protecție la fraudă).
- **Demo:** contul de test `test@nibiru.test` e proprietarul magazinului Galaxia, ca portalul să poată fi încercat imediat.
- **Unelte în portal:** statistici (aceeași vizualizare ca a platformei, doar pentru evenimentele lui), marketing (segmente, campanii email/SMS/WhatsApp și pixeli proprii), coadă virtuală, editorul de hărți de locuri, acreditări, rapoarte (decont și export contabil), coduri promoționale (valabile doar la evenimentele lui, inclusiv cele viitoare), lista participanților cu căutare, export CSV și retrimitere bilet, mesaje către deținătorii de bilete (email + cont, opțional SMS; doar informații despre eveniment, nu promoții), check-in la porți cu contul echipei (`/scanner?org=…`): doar biletele organizatorului, pe evenimentul ales, cu contor live.
- **Același cod ca panoul platformei:** marketingul, hărțile și acreditările folosesc componentele din `/admin`, cu rutele `/org/<magazin>/…` limitate la evenimentele organizatorului. Hărțile și campaniile lui nu apar în panoul platformei, iar ale platformei nu apar la el.
- **Marketing:** audiența unui organizator sunt doar cumpărătorii evenimentelor lui care au bifat acordul de marketing pe comandă; newsletterul NIBIRU nu contează ca acord pentru el. Linkurile din mesaje duc în magazinul lui (domeniu propriu / subdomeniu), cu UTM. Pixelii lui (Meta, TikTok, GA4, Conversions API) se încarcă doar în magazinul lui. Codurile promo din campanii pot fi doar ale lui. Coșul abandonat rămâne automatizarea platformei.
- **Coada virtuală:** organizatorul o creează pe o categorie a unui eveniment publicat; cât e activă, categoria se vinde doar prin ea (coș, casă, link direct). Accesul „community” (participanți NIBIRU, abonați, Annual Pass) e doar al platformei; organizatorul are „oricine” sau presale cu înscriere.

## Turnee și biblioteca de săli

- **Turneu / serie:** același spectacol în mai multe date și orașe (`/organizator/serie/nou`). Descrierea, artiștii și categoriile de bilete se setează o dată; fiecare reprezentație e un eveniment obișnuit (sala, data, stocul, check-in-ul, decontul, fazele de preț, coada și anulările lui). Textele comune se schimbă pe toate datele dintr-un loc.
- **Pentru cumpărători:** în catalog turneul apare o singură dată („Turneu · N date”); pe pagina evenimentului sunt celelalte date, iar `/serie/<turneu>` le arată pe toate, pe luni.
- **Biblioteca de săli** (portal → Săli): săli publice (ale platformei) + sălile fiecărui organizator (private), cu previzualizarea planului, capacitate și locuri accesibile; de pe fiecare sală pornești direct „Turneu aici” sau „Hartă de locuri”. La o reprezentație alegi sala; dacă are plan de locuri, harta evenimentului pornește cu planul copiat și **blocat** (secțiuni, rânduri, culoare, locuri accesibile), iar organizatorul doar pictează categoriile de preț peste locuri, setează prețurile și blochează locuri pentru invitații. Reprezentațiile din aceeași sală folosesc aceeași hartă. „Modifică planul” face din hartă o copie independentă.
- **Săli noi:** orice hartă desenată liber se salvează ca sală („Salvează ca sală”); organizatorul o refolosește la alte evenimente. Hărțile salvate din panoul platformei intră direct în biblioteca publică; propunerea unei săli de către organizator și publicarea ei de platformă există deocamdată doar în API (`POST /api/org/<magazin>/halls/<id>/propose`, `PATCH /api/admin/halls/<id>`), fără ecran de moderare. Se poate adăuga și o sală fără plan (nume, oraș, capacitate).
- **Atenție:** sălile din biblioteca demo (Sala Polivalentă Craiova, Sala Palatului) au **planuri aproximative, demonstrative**, nu planurile oficiale. Înainte de lansare, planurile se desenează după schițele oficiale de la administratorii sălilor.

## Schimbul de dată

- Deținătorul unui bilet din turneu îl mută din cont pe altă reprezentație (aceeași categorie, dacă mai sunt locuri), până cu N ore înainte (setabil). Plătește taxa de schimb (setabilă, implicit 0) și diferența, dacă noua dată e mai scumpă; dacă e mai ieftină, diferența nu se returnează.
- Biletul vechi se anulează (scannerul îl refuză), cel nou are QR nou, stocul se mută între reprezentații, iar banii trec în decont de la o dată la alta (rânduri de transfer în registru; decontul arată „bilete mutate”). Însoțitorul se mută odată cu titularul.
- La locurile numerotate schimbul se face deocamdată la casa de bilete (alegerea locului nou pe hartă nu e încă în fluxul din cont). Plata diferenței e simulată, ca restul plăților.

## Acces pentru persoanele cu dizabilități

- Pe fiecare eveniment (portal → eveniment → Acces): bilet gratuit pentru însoțitor, cota de bilete și informațiile de acces (rampă, lift, toaletă adaptată etc.), afișate pe pagina evenimentului.
- **Verificare la intrare (recomandat):** cumpărătorul declară că are certificat de încadrare în grad de handicap și primește imediat biletul de însoțitor; certificatul se arată la poartă. Platforma nu stochează documente medicale.
- **Aprobare de organizator:** cumpărătorul trimite numărul și valabilitatea certificatului, organizatorul aprobă. Datele certificatului se șterg automat la 7 zile după eveniment (date sensibile, minimizare GDPR).
- Biletul de însoțitor e gratuit, ocupă un loc din capacitate (la locurile numerotate, locul de lângă titular), nu se facturează și nu se poate revinde; la poartă scannerul arată că intră doar împreună cu titularul. Obligațiile legale exacte se verifică cu un jurist.

## Asistentul AI al organizatorului (MCP)

- **Modelul rulează la organizator:** își conectează asistentul (Claude, Cursor, VS Code sau orice client MCP) la magazinul lui; NIBIRU nu rulează modelul și nu plătește inferența, doar răspunde la apelurile de instrumente. Server MCP: `POST /api/mcp` (Streamable HTTP), compatibil cu protocolul nou (`2026-07-28`, fără sesiune, `server/discover`) și cu clienții mai vechi (`initialize`, 2025-03-26 … 2025-11-25).
- **Instrumente:** citire (evenimente, vânzări pe zile și categorii, repere anonime din piață, decont, audiență agregată, săli, turnee, campanii) și ciorne (eveniment sau turneu nepublicat, faze de preț, cod promo, campanie netrimisă, descriere). Plus prompturi gata făcute (raport săptămânal, plan de prețuri, turneu).
- **Limite deliberate:** asistentul nu vede emailuri, telefoane sau nume de cumpărători (datele pleacă la furnizorul de AI al organizatorului); nu poate publica, trimite mesaje, anula sau rambursa. Ciornele de campanie se trimit din portal de un om. Reperele din piață apar doar dacă se bazează pe cel puțin 3 evenimente. Fiecare apel e în jurnalul din portal; limită de 120 de apeluri pe minut pe conexiune.
- **Conectare:** portal → Asistent AI. Cu token (citire sau citire + ciorne, cu expirare opțională) pentru Claude Code, Cursor, VS Code sau API-ul Claude (MCP connector). Sau cu **OAuth 2.1 + PKCE** („Login cu NIBIRU”): înregistrare dinamică a clientului sau Client ID Metadata Documents, pagină de consimțământ (`/oauth/authorize`: magazin + permisiuni), token de acces de 1 oră, refresh token cu rotație, revocare din portal. Metadatele de descoperire sunt la `/.well-known/oauth-protected-resource` și `/.well-known/oauth-authorization-server`.
- **Producție:** conectorii din Claude (web / desktop) cer o adresă publică HTTPS; setează `PUBLIC_API_URL` (adresa la care răspunde `/api/mcp`) și `APP_URL`. Local, folosește varianta cu token.

## Faze de preț programate

- Pe fiecare categorie de bilete: până la 6 faze (ex. Early Bird → Standard → Ultima șansă). O fază se încheie la o dată (inclusiv ziua respectivă, UTC) sau după un număr de bilete vândute în categorie, cumulat de la început; atunci începe automat următoarea. Ultima fază nu are limită.
- Prețul curent se aplică peste catalog, deci coșul, casa de bilete, coada virtuală, upgrade-urile și pagina evenimentului folosesc același preț, fără altă logică. Pe pagina evenimentului apar faza curentă, numărătoarea inversă sau câte bilete mai sunt la prețul ăsta, plus prețul următor.
- Biletele deja vândute își păstrează prețul plătit; decontul arată mai multe prețuri unitare pe aceeași categorie.

## Rapoarte: decont și export contabil

- **Decontul pe eveniment** (`/organizator/raport/<magazin>/<eveniment>`): bilete pe categorii, canale și metode de plată, reduceri, rambursări, comision NIBIRU, taxe de card, comisioane de ambasador, ce a încasat direct organizatorul (numerar / POS propriu), net, plăți virate și ce mai e de primit, TVA, participare și facturi. Se printează sau se salvează ca PDF din browser („provizoriu” până după eveniment, apoi „final”). Nu ține loc de factură.
- **TVA:** se calculează cu cotele din integrarea Încasăm a organizatorului; fără ea, raportul face o estimare la 21% și o spune explicit.
- **Export contabil (CSV):** vânzări și rambursări (o linie pe fiecare linie de comandă, cu factura, clientul, cota, baza, TVA-ul, metoda de plată și cine a încasat banii) sau deconturi primite (sumă virată, comision, factura de comision). Format „Excel RO” (`;` și virgulă zecimală, UTF-8 cu BOM) sau CSV standard. Se importă în Saga, SmartBill sau WinMentor prin importul din Excel/CSV; maparea coloanelor se face o dată în programul de contabilitate. **SAF-T (D406) nu îl generează platforma:** îl produce programul de contabilitate din aceste înregistrări.

## Plăți rapide și plata în rate

- **Apple Pay / Google Pay:** butoane în checkout; portofelul furnizează numele, emailul (și telefonul), deci adresa nu mai e obligatorie. **În demo foaia de plată e simulată.** În producție trebuie SDK-ul de portofel al procesatorului (BT iPay, Netopia, Stripe etc.), verificarea domeniului pentru Apple Pay (fișierul `apple-developer-merchantid-domain-association` pe fiecare domeniu, inclusiv domeniile proprii ale organizatorilor) și contul de comerciant Google Pay; serverul primește un token de plată, nu datele cardului.
- **Rate pentru orice organizator:** se activează pe eveniment (la înscriere sau din Setări). Avans 10 RON, restul lunar până la eveniment. Organizatorul primește banii pe măsură ce se încasează: în decont intră doar partea plătită de client. Încasarea ratelor rămâne simulată până la integrarea procesatorului (plăți recurente cu card tokenizat).

## Fidelizare între organizatori

- **Puncte:** 1 punct pentru fiecare leu cheltuit la orice organizator de pe platformă (fără creditul cashless) și +50 puncte la prima intrare la fiecare eveniment. Se pot folosi la checkout: 1 punct = 0,05 RON, cel mult 20% din comandă (nu și la plata în rate).
- **Niveluri** (după punctele câștigate în total): Bronze → Silver (500, +10% puncte) → Gold (2.000, +25% și prioritate la presale) → Platinum (5.000, +50%).
- **Cine plătește reducerea:** platforma. Organizatorul primește prețul întreg, iar în registrul platformei apare un cost „loyalty”. La rambursare se retrag punctele câștigate pe partea rambursată; dacă o comandă expiră neplătită, punctele folosite revin în cont.
- **Recomandări:** în profil și pe prima pagină (cu cont), după organizatorii, tipurile de evenimente și orașele de la care a cumpărat; altfel, cele mai vândute. Evenimentele exclusive ale unui magazin apar doar celor care au mai cumpărat de la el; în magazinul unui organizator se recomandă doar evenimentele lui.
- Punctele sunt legate de email: cine a cumpărat fără cont le găsește când își face cont cu același email.

## Casa de bilete

- Biletele de la casă folosesc același coș și aceeași rezervare atomică de stoc ca vânzarea online, deci nu se poate vinde peste capacitate.
- **Tap to Pay** e simulat în demo. În producție se integrează SDK-ul SoftPOS al procesatorului (ex. Stripe Terminal Tap to Pay, Viva, myPOS); plata intră atunci prin platformă și se împarte ca orice vânzare online.
- **Numerar și terminalul propriu:** banii rămân la organizator, deci în decont se reține doar comisionul platformei (rând negativ).
- **Fiscal:** vânzările fără email nu primesc factură automată; se înregistrează cu bon fiscal la casa de marcat (AMEF). Cu email, factura se emite prin Încasăm ca la online.
- Biletul tipărit are QR static semnat (`NBP:…`), valabil o singură intrare pe zi; biletul trimis pe SMS / email se deschide la `/bilet/<link>` cu QR dinamic.

## Upgrade-uri și anulări

- **Upgrade:** clientul plătește diferența + taxa; biletul vechi devine invalid, primește bilet nou (QR nou), stocul se mută dintr-o categorie în alta, iar suma intră în decontul organizatorului. Licitația rezervă locurile până la final; câștigătorii sunt debitați cu cardul salvat, ceilalți nu plătesc nimic.
- **Anulare fără voucher:** toți sunt rambursați imediat. **Cu voucher / la amânare:** fiecare client alege din linkul primit până la termen; după termen se aplică automat rambursarea (anulare) sau păstrarea biletului (amânare).
- **Rambursarea:** biletele se anulează (scannerul le refuză), locurile se eliberează (la amânare se pot revinde și se anunță upgrade-urile), banii se întorc pe card (în demo: simulat; în producție, API-ul de refund al procesatorului), factura se stornează în Încasăm (storno + restituire), iar registrul organizatorului primește rânduri negative. Taxa cardului nu se recuperează de la procesator, deci rămâne cost al organizatorului.
- **Voucherul:** cod nominal (doar pentru emailul clientului), o singură folosire, valabil 12 luni, la celelalte evenimente ale organizatorului.

## Încasări împărțite și plăți către organizatori

La fiecare comandă plătită, registrul (`ledger`) primește câte un rând pe organizator și eveniment:

| | Exemplu: 2 bilete Galaxia, 1.078 RON |
|---|---|
| Vândut brut (fără creditul cashless și fără revânzări) | 1.078,00 |
| − comision platformă (3% + 1 RON × 2 bilete) | 34,34 |
| − taxa cardului (1,4%, estimată, proporțional) | 15,09 |
| − comisionul ambasadorului (dacă vânzarea a venit printr-un link `?ref=`) | 0 |
| **= net organizator** | **1.028,57** |

- **Cine primește ce:** evenimentele unui magazin white label sunt ale organizatorului lui; restul sunt evenimente proprii NIBIRU (nu se plătesc către nimeni). Creditul cashless rămâne la platformă (e datorie față de client), revânzarea merge la vânzător.
- **Rezervă:** implicit banii se eliberează după eveniment + 3 zile (anulări, chargeback). Organizatorii de încredere pot primi un avans (ex. 40% la N zile după vânzare) sau eliberare la N zile după fiecare vânzare. Regula se schimbă din contul organizatorului și se aplică imediat.
- **Plăți:** doar către conturi verificate (denumire, CUI, IBAN valid — cifra de control e verificată). Program zilnic / săptămânal / lunar / manual, cu prag minim. Fiecare plată are decont pe evenimente (de tipărit/PDF), iar ajustările (rambursări, penalități) intră în următoarea plată.
- **Factura de comision:** la fiecare plată, platforma emite automat prin Încasăm factura pentru comision + procesare către CUI-ul organizatorului, marcată ca încasată prin reținere din decont (necesită Facturare → NIBIRU conectat).
- **Banca:** în demo transferul e simulat. Cu `PAYOUT_MODE=export` descarci fișierul CSV (beneficiar, CUI, IBAN, sumă, detalii), îl încarci în internet banking și confirmi plățile în panou. Pentru plăți complet automate: API-ul băncii (PSD2 / plăți în lot) sau un furnizor de plăți pentru marketplace (Stripe Connect, Adyen for Platforms, Mangopay) — atunci și încasarea se face direct împărțit, la procesator.

## Acreditări

1. `/admin` → Acreditări → **Zone & categorii**: zonele evenimentului și ce zone primește implicit fiecare categorie; ce categorii acceptă cereri publice.
2. Presa, voluntarii și furnizorii cer acreditare din **`/acreditare/<eveniment>`**. Organizatorul aprobă (poate schimba zonele) sau respinge cu motiv; persoana primește notificare.
3. Staff-ul și artiștii se adaugă manual sau prin **import** (lipești din Excel: nume, email, categorie, organizație, rol).
4. Acreditarea apare în contul cu acel email (**Profil → Acreditările mele**), cu același **QR dinamic** ca biletele (se schimbă la 15 s, merge offline).
5. La poartă, **scannerul** alege zona: acreditarea intră doar în zonele ei (cu reintrare), biletele dau acces general (VIP doar biletele VIP). Revocarea are efect la următoarea scanare. Toate scanările, inclusiv refuzurile, intră în **jurnalul de acces**; panoul arată câți sunt prezenți pe fiecare zonă.

## Limbă și monedă

- **Limba:** română sau engleză, detectată din browser și aleasă din antet (globul) sau din meniul mobil. Traducerile folosesc textul românesc drept cheie (`t('Adaugă în coș')`), deci ce nu e tradus rămâne în română. Sunt traduse: navigarea, prima pagină, lista și pagina evenimentelor (inclusiv descrierile festivalurilor), alegerea locului, coșul, checkout-ul, confirmarea, contul, biletele, acreditările și mesajele frecvente de eroare. Panoul organizatorului rămâne în română. Pentru o limbă nouă: un fișier `client/src/i18n/<limba>.js` și o intrare în `LANGS`.
- **Moneda:** prețurile se pot afișa în RON, EUR, USD, GBP, HUF, MDL, UAH, la cursul **BNR** al zilei (`https://curs.bnr.ro/nbrfxrates.xml`, reîmprospătat la 3 ore, cu rezervă locală). **Plata se face mereu în RON**: în coș și la checkout totalul e afișat în RON, cu echivalentul orientativ alături.

## Coada: admitere continuă (implicit) sau valuri

- **Continuă (`rolling`, implicit):** cel mult N oameni (ex. 1.000) cumpără simultan; când unul termină, intră imediat următorul. Nu se admit mai mulți oameni decât biletele rămase (+10% pentru cei care renunță), ca nimeni să nu aștepte degeaba.
- **Valuri (`waves`):** intră N deodată; următorul val pornește când s-a terminat cel curent.

Se alege per drop din `/admin` → Drop-uri.

## Test de încărcare — rezultate

`npm run loadtest` (sau `node server/loadtest/queue-sim.mjs --admission rolling|waves`) simulează 10.000 de utilizatori în paralel pentru 5.000 de bilete, cu fereastra de 15 min comprimată la 30 s. Comportament simulat: 10% boți care intră în prima secundă, 30% intră după start, 5% dau refresh, 6% renunță, 3% au plata refuzată, cantități 1/2/4.

| | Admitere continuă | Valuri de 1.000 |
|---|---|---|
| Bilete vândute / stoc | 5.000 / 5.000 | 5.000 / 5.000 |
| Server = client = bilete QR emise | ✅ | ✅ |
| Sold-out după start | **20 s** | 97 s |
| Așteptare până la cumpărare (p50 / p95) | **7 s / 15 s** | 60 s / 91 s |
| Admiși fără bilete rămase | 0,5% | 0,7% |
| Cereri HTTP totale | **~67.000** | ~344.000 |
| Boți vs. sala de așteptare (au cumpărat) | 51,9% vs 53,5% | 52,6% vs 53,2% |
| Corelație sosire ↔ poziție | ≈ 0 | ≈ 0 |
| Refresh care a adus o poziție mai bună | 0 | 0 |
| Erori de rețea | 0 | 0 |
| Latență p99 (status / hold / purchase) | 7 / 7 / 9 ms | 19 / 13 / 13 ms |

Rulat pe un singur proces Node, cu `DB_MEMORY=1`. Rapoartele JSON se salvează în `server/loadtest/results/`.

### Test de stres: limita unui singur server

`node server/loadtest/stress.mjs --base http://localhost:4100 --users 40000 --arrival 30 --batch 4000` crește presiunea până apar erori. Rulează-l doar pe un server separat, în memorie (`DB_MEMORY=1 PORT=4100`): fiecare bilet vândut în test devine o comandă în baza serverului. Scriptul refuză să pornească fără `--base`. Generatorul rulează pe mai multe fire, iar serverul pornit cu `MONITOR_FILE=... node --import ./loadtest/monitor.mjs index.js` măsoară cât de ocupată e bucla de evenimente.

Rezultate pe un laptop (Ryzen 9 4900H), serverul într-un singur proces:

| Oameni pe minut (în coadă) | Răspuns median | Procesor | Oameni pierduți | Peste stoc |
|---|---|---|---|---|
| 40.000 (20.000) | 3 ms | 53% | 0% | 0 |
| 60.000 (30.000) | 7 ms | 79% | 0% | 0 |
| 80.000 (40.000) | 0,45 s | 94–100% | 9,4% | 0 |
| 120.000 (80.000) | 4,9 s | 99% | 4,1% | 0 |
| 200.000 (150.000) | 9,5 s | 99% | 1% | 0 |

Limita actuală: ~60.000 de oameni pe minut (~30.000 simultan în coadă). Plafonul e procesorul unui singur proces (~9.900 cereri/s). Salvarea în fișier JSON nu schimbă plafonul, doar crește timpul de răspuns la vârf. Mai sus, site-ul rămâne corect (nicio comandă pe jumătate, niciun bilet peste stoc), dar lent. Pentru 100.000 de oameni: statusul cozii în CDN, Redis pentru coadă și stoc, mai multe instanțe de API.

## Domenii pentru organizatori (white label)

1. În `/admin` → White label, magazinul primește automat `subdomeniu.nibiru.ro` (SSL prin certificat wildcard).
2. Opțional, organizatorul vine cu domeniul lui (ex. `bilete.festival.ro`) și adaugă la furnizorul de DNS:
   - `CNAME bilete.festival.ro → tenants.nibiru.ro` (traficul vine la noi)
   - `TXT _nibiru-verify.bilete.festival.ro = nibiru-verify=<token>` (dovada că domeniul e al lui)
3. „Verifică DNS” face verificarea reală. Până atunci domeniul nu e servit și nu primește certificat; subdomeniul rămâne mereu activ ca rezervă.
4. SSL pentru domeniile proprii: emitere automată la prima cerere, de ex. Caddy cu `on_demand_tls { ask https://nibiru.ro/api/tls/allowed }` sau Cloudflare for SaaS. Endpoint-ul răspunde 200 doar pentru domeniile verificate.

## Structură

```
server/
  index.js            bootstrap + montarea rutelor
  lib/queue.js        coada (loterie, valuri, fereastră, stoc atomic)
  lib/tickets.js      bilete, TOTP, anulare/reemitere, scanare, pass viu
  lib/pricing.js      coș unificat, stoc, pachete, faze Promenadă, rate
  lib/orders.js       onorare comenzi, cashless, comisioane, notificări
  lib/seats.js        locuri alăturate pentru Squad Mode (pe harta evenimentului)
  lib/seatmaps.js     hărți de locuri: geometrie, stare locuri, rezervare, „cele mai bune locuri”
  lib/invoicing.js    facturare Încasăm (MCP) în fundal, cu reîncercări
  lib/incasam-mock.js simulatorul Încasăm pentru demo
  lib/promo.js        coduri promoționale
  lib/marketing.js    audiență, segmente, mesaje, coș abandonat, pixeli + Conversions API
  lib/payouts.js      împărțirea încasărilor, rezervă, plăți către organizatori, factura de comision
  lib/accreditations.js  acreditări, zone, scanare pe zone (bilete + acreditări)
  lib/fx.js           cursul BNR pentru afișarea prețurilor în alte monede
  lib/organizers.js   conturi de organizator, roluri, evenimentele create din portal
  lib/upgrades.js     upgrade-uri după cumpărare + licitații
  lib/cancellations.js anulare / amânare, cazuri de rambursare, vouchere
  lib/pricephases.js  faze de preț programate (Early Bird → Standard → …)
  lib/loyalty.js      puncte de fidelitate, niveluri, recomandări
  lib/halls.js        biblioteca de săli, hărți pe sală (geometrie blocată)
  lib/series.js       turnee / serii, schimbul de dată
  lib/access.js       bilet de însoțitor, informații de acces
  lib/settlement.js   decontul pe eveniment (portal, PDF, MCP)
  lib/mcp-tools.js    instrumentele asistentului AI (MCP)
  lib/store.js        stocare JSON cu scriere amânată
  routes/             catalog, account, orders, drops, resale, wallet, ambassador,
                      demand, assistant, squad, social, friends, memories, admin,
                      invoicing, marketing, analytics, seatmaps, payouts, accreditations, locale,
                      organizer, boxoffice, aftersale, orgtools, orgplus, series, mcp
  data/               evenimente, locații, extra-uri, date demo platformă
  loadtest/           queue-sim.mjs
client/src/
  pages/              site-ul
  pages/platform/     paginile platformei (încărcate la cerere)
  pages/platform/admin/  Statistici, Decontări, Facturare, Marketing, editorul de hărți, Acreditări
  pages/organizer/    înscriere, panou, eveniment, faze de preț, coadă, rapoarte, decont, casa de bilete
  components/         Poster, TicketCard (QR dinamic), SeatPicker, charts, …
  lib/totp.js         TOTP în browser (identic cu serverul)
  lib/seatmap.js      geometria hărților (identică cu serverul)
  lib/track.js        statistici proprii + pixeli, după consimțământ
  lib/i18n.js         limbă (t('text românesc')) + moneda de afișare
  i18n/en.js          dicționarul englez; i18n/content.js — descrierile evenimentelor
```

## De știut înainte de lansare

- **Plata e simulată** (comenzi, drop-uri, squad, asistent, revânzare). Trebuie integrat procesatorul (ex. BT iPay) cu confirmare prin callback; „cardul salvat” devine tokenul procesatorului. Site-ul nu colectează date de card.
- **Plăți rapide:** Apple Pay / Google Pay sunt simulate; vezi secțiunea de mai sus pentru ce trebuie în producție.
- **Cozile virtuale stau în memorie:** o repornire a serverului le resetează (inclusiv cele create de organizatori).
- **Săli demo:** planurile sălilor din bibliotecă sunt aproximative; se înlocuiesc cu planurile oficiale înainte de vânzare.
- **MCP / OAuth:** pentru conectorii din Claude e nevoie de HTTPS public și de `PUBLIC_API_URL`; tokenurile se păstrează doar ca hash.
- **Mai multe instanțe:** coada și stocul stau în memoria unui proces (atomic, single-thread). Pentru scalare orizontală: Redis (ZSET pentru coadă, `DECRBY` pe stoc) + PostgreSQL în loc de fișierul JSON.
- **Taxa procesatorului:** `CARD_REFUND_FEE` are o valoare-exemplu (2 RON). Setează valoarea reală din contractul cu procesatorul; pragul se actualizează automat în aplicație și în Regulament. Clauza cashless din Regulament trebuie validată de un jurist.
- **Apple / Google Wallet** necesită Pass Type ID + certificat (Apple), respectiv cont de emitent + service account (Google). Până atunci biletul funcționează offline în aplicație.
- **Găsit prietenul la ultimii metri** cu Bluetooth/UWB (ca Find My) necesită aplicație nativă; în browser: GPS + busolă + flare.
- **Asistentul AI:** cu `ANTHROPIC_API_KEY` folosește Claude (`claude-opus-5-5`, efort `low`, fallback pe server la refuz); fără cheie, mod simplu pe reguli.
- **Conținut demo:** FAQ, articole, documente legale, evenimentele din alte orașe, programul pe scene, profilurile sociale, campaniile Bring the Artist și aglomerația sunt date demo. Imaginile sunt generate (SVG).
