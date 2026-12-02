import { t } from '../lib/i18n.js';
export const DIAL_CODES = [
  ['RO', '+40', 'România'],
  ['MD', '+373', 'Republica Moldova'],
  ['BG', '+359', 'Bulgaria'],
  ['HU', '+36', 'Ungaria'],
  ['RS', '+381', 'Serbia'],
  ['UA', '+380', 'Ucraina'],
  ['DE', '+49', 'Germania'],
  ['AT', '+43', 'Austria'],
  ['IT', '+39', 'Italia'],
  ['ES', '+34', 'Spania'],
  ['FR', '+33', 'Franța'],
  ['GB', '+44', 'Regatul Unit'],
  ['IE', '+353', 'Irlanda'],
  ['NL', '+31', 'Olanda'],
  ['BE', '+32', 'Belgia'],
  ['CH', '+41', 'Elveția'],
  ['PL', '+48', 'Polonia'],
  ['CZ', '+420', 'Cehia'],
  ['GR', '+30', 'Grecia'],
  ['TR', '+90', 'Turcia'],
  ['PT', '+351', 'Portugalia'],
  ['SE', '+46', 'Suedia'],
  ['DK', '+45', 'Danemarca'],
  ['NO', '+47', 'Norvegia'],
  ['FI', '+358', 'Finlanda'],
  ['IL', '+972', 'Israel'],
  ['AE', '+971', 'Emiratele Arabe Unite'],
  ['US', '+1', 'SUA / Canada'],
  ['KR', '+82', 'Coreea de Sud'],
];

export default function PhoneInput({ dial, phone, onDial, onPhone, invalid }) {
  return (
    <div className={`phone-input ${invalid ? 'is-invalid' : ''}`}>
      <select value={dial} onChange={(e) => onDial(e.target.value)} aria-label={t('Prefix țară')}>
        {DIAL_CODES.map(([iso, code, name]) => (
          <option key={iso} value={code}>
            {iso} {code} — {name}
          </option>
        ))}
      </select>
      <input type="tel" inputMode="tel" autoComplete="tel-national" placeholder="7xx xxx xxx" value={phone} onChange={(e) => onPhone(e.target.value)} />
    </div>
  );
}
