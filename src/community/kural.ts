/**
 * v0.49.0 — APS Community & Culture: the Thirukkural library (all 1,330 kurals, internal — no outside API) and the daily choice.
 *
 * src/community/kural.json (built once from the MIT-licensed open dataset github.com/tk120404/thirukkural):
 *   kurals[i] = [line1, line2, transliteration, popeVerse, prose]   (i = kural number − 1)
 *   Tamil text (public domain), English verse by Rev. G. U. Pope (1886, public domain) and the dataset's English prose.
 *   Modern Tamil commentaries and modern English translations are deliberately NOT included (copyright).
 *
 * The kural of the day is worked out from the date in New York time, so every user sees the same kural all day and nothing has to be
 * stored. By default it rotates through Aram (Virtue) and Porul (Wealth), kurals 1–1080: Inbam (Love, 1081–1330) is love poetry and
 * is only included when an administrator switches it on (a school dashboard used by children).
 */
import data from './kural.json';

export interface KuralChapter { n: number; ta: string; tr: string; en: string; iyal: string; iyalEn: string; paal: number; from: number; to: number }
export interface Kural {
  n: number; line1: string; line2: string; transliteration: string; popeVerse: string; prose: string;
  chapter: { n: number; ta: string; tr: string; en: string }; iyal: { ta: string; en: string }; paal: { n: number; ta: string; en: string };
}

const K = (data as { kurals: string[][] }).kurals;
const CH = (data as { chapters: KuralChapter[] }).chapters;
const PAAL = (data as { paals: { n: number; ta: string; en: string }[] }).paals;
export const KURAL_COUNT = K.length;          // 1330
export const ARAM_PORUL_LAST = 1080;          // Inbam (Love) starts at 1081

export function kural(n: number): Kural | null {
  if (!Number.isInteger(n) || n < 1 || n > K.length) return null;
  const [line1, line2, transliteration, popeVerse, prose] = K[n - 1];
  const c = CH[Math.floor((n - 1) / 10)];
  const p = PAAL.find((x) => x.n === c.paal) || { n: c.paal, ta: '', en: '' };
  return { n, line1, line2, transliteration, popeVerse, prose, chapter: { n: c.n, ta: c.ta, tr: c.tr, en: c.en }, iyal: { ta: c.iyal, en: c.iyalEn }, paal: { n: p.n, ta: p.ta, en: p.en } };
}

/** Days since 1970-01-01 for the calendar date in New York (the school's time zone), so the kural changes at midnight ET. */
export function etDayNumber(d: Date): number {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); // YYYY-MM-DD
  return Math.floor(Date.parse(parts + 'T00:00:00Z') / 86_400_000);
}
export function etDateLabel(d: Date): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(d);
}

/** The kural for a date: a pinned number wins; otherwise the daily rotation (1–1080, or 1–1330 with Inbam). */
export function kuralOfDay(d: Date, opts: { pinned?: number; includeInbam?: boolean } = {}): Kural {
  if (opts.pinned && kural(opts.pinned)) return kural(opts.pinned)!;
  const span = opts.includeInbam ? KURAL_COUNT : ARAM_PORUL_LAST;
  // a fixed stride (coprime with both spans) so consecutive days move through different chapters instead of 1, 2, 3 …
  const i = ((etDayNumber(d) * 37) % span + span) % span;
  return kural(i + 1)!;
}

/** Original APS illustrations in public/community/ (drawn for APS — no outside images, nothing to license). One a day. */
export const HERITAGE_ART = [
  { id: 'kuthuvilakku', ta: 'குத்துவிளக்கு', en: 'Kuthuvilakku', caption: 'The brass lamp lit to begin every auspicious occasion in a Tamil home.' },
  { id: 'kolam', ta: 'கோலம்', en: 'Kolam', caption: 'Rice-flour patterns drawn at the doorstep each dawn — a welcome that also feeds ants and birds.' },
  { id: 'gopuram', ta: 'கோபுரம்', en: 'Gopuram', caption: 'The towering gateway of the great Tamil temples, carved tier upon tier.' },
  { id: 'olaichuvadi', ta: 'ஓலைச்சுவடி', en: 'Olaichuvadi', caption: 'Palm-leaf manuscripts that carried the Thirukkural and Tamil literature through the centuries.' },
  { id: 'veenai', ta: 'வீணை', en: 'Veenai', caption: 'The veena — the classical stringed instrument of Carnatic music.' },
  { id: 'pongal', ta: 'பொங்கல்', en: 'Pongal', caption: 'The harvest festival of thanksgiving — the pot boils over for a year of plenty.' },
] as const;
export function artOfDay(d: Date): (typeof HERITAGE_ART)[number] {
  return HERITAGE_ART[((etDayNumber(d) % HERITAGE_ART.length) + HERITAGE_ART.length) % HERITAGE_ART.length];
}
