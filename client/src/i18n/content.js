// Conținutul evenimentelor în engleză (descrieri, subtitluri). Ce lipsește rămâne în română.
import { getLocale } from '../lib/i18n.js';

const EN = {
  'galaxia-2027': 'Four days of music, dancing and summer vibes by the sea. Galaxia brings the biggest names in reggaeton, EDM and international pop to the NIBIRU Arena stage, with stadium-scale production and fireworks every night.',
  'nebulax-2027': "NIBIRU's electronic music festival: techno, house and afro house from sunset to sunrise, with a sound system built for dancing and an immersive light show.",
  'rock-days-2027': 'Two days of Romanian and alternative rock, from legends of the genre to the bands filling venues right now. Guitars, mosh pits and singing along by the sea.',
  'kpop-days-2027': "Europe's biggest K-Pop festival returns to NIBIRU: idols from Korea, spectacular choreography, random play dance and a community of fans from all over the world.",
  'stardust-2027': "The hits of the '90s and 2000s performed live by the artists who made them famous. Nostalgia, dancing and choruses everybody knows.",
  'retrograde-2027': "The end of summer belongs to 2000s hip-hop and R&B: international legends and heavyweights of the local scene, in a weekend that closes the season.",
  'popcorn-days-2027': "Three days of colourful, carefree pop: Gen Z's favourite artists, giant karaoke moments and a stage full of confetti.",
  'beach-please-festival-2027': "Europe's biggest hip-hop festival. Ticket details for the 2027 edition will be announced soon.",
};
const BY_PREFIX = [
  ['leo-de-la-rosiori-balkan-fire', () => 'Balkan Fire brings a night of manele, Balkan rhythms and stadium energy to the NIBIRU Arena, with Leo de la Roșiori and special guests.'],
  ['the-fool-stand-up', () => 'A stand-up comedy night at The Fool, with reserved seating. Pick your seats on the map, or buy as a group and we will seat you next to your friends, even if you have different budgets.'],
];
const BY_CATEGORY = {
  'center-stage': (ev) => `${ev.title} takes the Center Stage, the main stage of the NIBIRU Promenade. The concert is included in the Promenade access ticket: come along, grab something good to eat and get a spot in front of the stage.`,
  berarie: (ev) => `Concert night at Berăria NIBIRU with ${ev.title}. Cold beer, good food and over 1,000 table seats, powered by URSUS.`,
};
const SUBTITLES = { 'Berăria NIBIRU': 'NIBIRU Beer Garden', 'NIBIRU Center Stage': 'NIBIRU Center Stage', 'The Fool · locuri numerotate': 'The Fool · reserved seating' };

export function eventDescription(ev) {
  if (getLocale().lang !== 'en' || !ev) return ev?.description;
  return EN[ev.slug] || BY_PREFIX.find(([p]) => ev.slug.startsWith(p))?.[1](ev) || BY_CATEGORY[ev.category]?.(ev) || ev.description;
}
export function eventSubtitle(ev) {
  if (getLocale().lang !== 'en' || !ev?.subtitle) return ev?.subtitle;
  return SUBTITLES[ev.subtitle] || ev.subtitle;
}
