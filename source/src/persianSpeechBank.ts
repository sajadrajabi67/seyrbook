// Persian colloquial speech bank for Seyrbook's voice assistant.
// This module only interprets recognized text; Android's existing speech engine is unchanged.

const NUMBER_WORDS: Record<string, number> = {
  صفر: 0, یک: 1, یه: 1, یك: 1, دو: 2, سه: 3, چهار: 4, پنج: 5, پنجه: 5, شش: 6, هفت: 7, هشت: 8, نه: 9,
  ده: 10, یازده: 11, دوازده: 12, سیزده: 13, چهارده: 14, پانزده: 15, شانزده: 16, شونزده: 16, هفده: 17, هجده: 18, هیجده: 18, نوزده: 19,
  بیست: 20, سی: 30, چهل: 40, پنجاه: 50, شصت: 60, هفتاد: 70, هشتاد: 80, نود: 90,
  صد: 100, دویست: 200, سیصد: 300, چهارصد: 400, پانصد: 500, ششصد: 600, هفتصد: 700, هشتصد: 800, نهصد: 900,
  هزار: 1000, اول: 1, یکم: 1, دوم: 2, سوم: 3, چهارم: 4, پنجم: 5, ششم: 6, هفتم: 7, هشتم: 8, نهم: 9, دهم: 10, یازدهم: 11, دوازدهم: 12, سیزدهم: 13, چهاردهم: 14, پانزدهم: 15, شانزدهم: 16, هفدهم: 17, هجدهم: 18, نوزدهم: 19, بیستم: 20, بیست‌ویکم: 21, بیست‌ودوم: 22, بیست‌وسوم: 23, بیست‌وچهارم: 24, بیست‌وپنجم: 25, بیست‌وششم: 26, بیست‌وهفتم: 27, بیست‌وهشتم: 28, بیست‌ونهم: 29, سی‌ام: 30, سی‌ویکم: 31,
};

export const PERSIAN_SPEECH_BANK = {
  passenger: ['مسافری', 'مسافر', 'سرویس مسافری', 'قطار رفتم', 'قطار رفتیم', 'قطار رو بردم', 'قطار را بردم', 'قطار بردم', 'حرکت کردم', 'راه افتادم', 'عازم شدم'],
  duty: ['کشیک', 'دپو', 'مانور', 'شیفت کشیک'],
  outbound: ['قطار رفت', 'قطار رفتم', 'قطار رفتیم', 'قطار رو بردم', 'قطار را بردم', 'قطار بردم', 'بردم قطار', 'بردیم قطار', 'رفتم با قطار', 'رفتیم با قطار', 'حرکت کردم', 'راه افتادم', 'از ایستگاه'],
  inbound: ['قطار برگشت', 'قطار برگشتم', 'قطار برگشتیم', 'قطار رو برگردوندم', 'قطار را برگرداندم', 'برگشتم با قطار', 'برگشتیم با قطار', 'برگشتم', 'به مقصد رسیدم'],
  colleaguePrefixes: ['با', 'همراه', 'همکارم', 'همکار', 'رفیقم', 'کنار', 'به اتفاق'],
  honorifics: ['آقای', 'اقای', 'جناب', 'خانم', 'مهندس'],
  origins: ['از', 'مبدأ', 'مبدا', 'از ایستگاه'],
  destinations: ['به', 'تا', 'سمت', 'به مقصد'],
  dateWords: ['امروز', 'دیروز', 'فردا', 'پریروز', 'پس فردا'],
  timeWords: ['ساعت', 'دقیقه', 'ربع', 'نیم', 'صبح', 'ظهر', 'عصر', 'شب'],
  dutyTypes: ['دپو', 'مانور'],
  corrections: ['اصلاح کن', 'اشتباه گفتم', 'منظورم', 'درستش', 'به جای قبلی', 'عوضش کن'],
} as const;

export function normalizeRailSpeech(value: unknown): string {
  // Native speech callbacks and older Android bridges may provide non-string payloads.
  // Coerce at the parser boundary so a malformed value cannot crash the assistant UI.
  return String(value ?? '')
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/ۀ/g, 'ه')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[،؛,.!?؟]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function hasRailDutyIntent(value: string): boolean {
  const text = normalizeRailSpeech(value);
  return /کشیک|دپو|مانور|شیفت\s*کشیک/u.test(text);
}

export function hasRailPassengerIntent(value: string): boolean {
  const text = normalizeRailSpeech(value);
  return /مسافری|مسافر|قطار|حرکت\s*کردم|راه\s*افتادم|عازم\s*شدم|رفتم\s+به\s+/u.test(text);
}

export function parseRailNumber(value: string): number | null {
  const text = normalizeRailSpeech(value).replace(/عدد|شماره|کد|قطار|ساعت|دقیقه/g, ' ').trim();
  const digit = text.match(/[۰-۹0-9]+/);
  if (digit) return Number(digit[0].replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))));
  const words = text.split(/\s+/).filter((word) => word && word !== 'و');
  if (!words.length || words.some((word) => NUMBER_WORDS[word] === undefined)) return null;
  // Spoken Persian train numbers are additive: «سیصد و هجده» => 318.
  return words.reduce((sum, word) => sum + NUMBER_WORDS[word], 0);
}

const numberWordPattern = '(?:صفر|یک|یه|دو|سه|چهار|پنج|پنجه|شش|هفت|هشت|نه|ده|یازده|دوازده|سیزده|چهارده|پانزده|شانزده|شونزده|هفده|هجده|هیجده|نوزده|بیست|سی|چهل|پنجاه|شصت|هفتاد|هشتاد|نود|صد|دویست|سیصد|چهارصد|پانصد|ششصد|هفتصد|هشتصد|نهصد|هزار)';
const spokenNumberPattern = '(?:[۰-۹0-9]{1,4}|'+numberWordPattern+'(?:\\s+و?\\s*'+numberWordPattern+')*)';

export function extractRailTrain(value: string, direction: 'outbound' | 'inbound'): string {
  const text = normalizeRailSpeech(value);
  const verbs = direction === 'outbound'
    ? '(?:رفت|رفتم|رفتیم|رو\\s*بردم|را\\s*بردم|بردم|بردیم|حرکت\\s*کردم|راه\\s*افتادم)'
    : '(?:برگشت|برگشتم|برگشتیم|رو\\s*برگردوندم|را\\s*برگرداندم|برگردوندم)';
  const before = direction === 'outbound'
    ? '(?:قطار\\s*'+verbs+'|'+verbs+'\\s*(?:با\\s*)?قطار)'
    : '(?:قطار\\s*'+verbs+'|'+verbs+'\\s*(?:با\\s*)?قطار)';
  const afterCue = new RegExp(before+'\\s*(?:شماره\\s*|کد\\s*)?('+spokenNumberPattern+')','u');
  const match = text.match(afterCue);
  if (match) {
    const number = parseRailNumber(match[1]);
    if (number !== null && number > 0 && number <= 9999) return String(number);
  }
  const numberBeforeVerb = new RegExp('قطار\\s*(?:شماره\\s*)?('+spokenNumberPattern+')\\s*(?:رو\\s*|را\\s*)?'+verbs,'u');
  const beforeMatch = text.match(numberBeforeVerb);
  if (beforeMatch) {
    const number = parseRailNumber(beforeMatch[1]);
    if (number !== null && number > 0 && number <= 9999) return String(number);
  }
  return '';
}

export function extractRailTrainNumbers(value: string): string[] {
  const text = normalizeRailSpeech(value);
  const re = new RegExp('قطار(?:مون|مان|م)?\\s*(?:شماره\\s*|کد\\s*)?('+spokenNumberPattern+')','gu');
  const found: string[] = [];
  for (const match of text.matchAll(re)) {
    const number = parseRailNumber(match[1]);
    if (number !== null && number > 0 && number <= 9999) found.push(String(number));
  }
  return [...new Set(found)];
}

export function extractRailColleague(value: string): string {
  const text = normalizeRailSpeech(value);
  // Stop at the first field cue or action word; never absorb "تاریخ رفت"
  // (or later train details) into the colleague's name.
  const stopWords = '(?:تاریخ|کد|شماره|قطار(?:مون|مان|م)?|ساعت|همکارم?|امروز|دیروز|فردا|پریروز|پس\\s*فردا|حرکت|رفتم|رفتیم|رفت|بردم|بردیم|برگشتم|برگشت|رسیدم|در|با|توضیحات|توضیح|رزرو|و)';
  const token = '(?!(?:' + stopWords + ')(?:\\s|$))[\\u0600-\\u06FF‌]+';
  const name = '(' + token + '(?:\\s+' + token + '){0,1})';
  const honorific = '(?:(?:آقای|اقای|جناب|خانم|مهندس)\\s+)?';
  const prefix = '(?:همکارم?(?:\\s+به نام)?\\s+|با\\s+(?:(?:همکارم?|رفیقم)\\s+)?|همراه\\s+|رفیقم\\s+|کنار\\s+|به\\s+اتفاق\\s+)';
  const stop = '(?=\\s+' + stopWords + '(?:\\s|$)|$)';
  const explicitPattern = new RegExp(prefix + honorific + name + stop, 'gu');
  const explicitMatches = [...text.matchAll(explicitPattern)];
  // If the user corrects a name in the same recording, the latest explicit
  // colleague mention replaces every earlier candidate.
  const explicit = explicitMatches.length ? explicitMatches[explicitMatches.length - 1] : null;
  // Some speech engines omit the introductory words. Accept a name at the
  // beginning only when it is immediately followed by a known field cue.
  const leading = explicit ? null : text.match(new RegExp('^' + honorific + name + stop, 'u'));
  const match = explicit || leading;
  if (!match) return '';
  return match[1].trim().replace(/(?:بودم|هستم|است|بود)$/u, '').trim();
}
export function extractRailRoute(value: string): { origin: string; destination: string } {
  const text = normalizeRailSpeech(value);
  const stationToken='(?!(?:از|به|تا|قطار|ساعت|امروز|دیروز|فردا|پریروز|پس\\s*فردا|حرکت|رفتم|رفتیم|بردم|بردیم|برگشتم|رسیدم|در|با|توضیحات|توضیح)(?:\\s|$))[\\u0600-\\u06FF‌]+';
  const station = stationToken+'(?:\\s+'+stationToken+')?';
  const stop = '(?=\\s+(?:به|تا|از|قطار|ساعت|حرکت|راه|رفتم|رفتیم|بردم|بردیم|برگشتم|رسیدم|آمدم|و|بعد|امروز|دیروز|فردا)(?:\\s|$)|$)';
  const originMatch = text.match(new RegExp('(?:از\\s+(?:ایستگاه\\s+)?|مبدأ\\s*)('+station+')'+stop,'u'));
  const destinationMatch = text.match(new RegExp('(?:به\\s+(?:ایستگاه\\s+)?|تا\\s+(?:ایستگاه\\s+)?|سمت\\s+)('+station+')'+stop,'u'));
  return { origin: originMatch?.[1]?.trim() || '', destination: destinationMatch?.[1]?.trim() || '' };
}

export function parseRailTime(value: string): string | null {
  let text = normalizeRailSpeech(value).replace(/^(?:ساعت|حدود|تقریبا)\s*/u, '').replace(/\s*(?:صبح|ظهر|عصر|شب)$/u, (part) => part.trim());
  const period = /صبح|ظهر|عصر|شب/u.exec(text)?.[0] || '';
  const asciiDigits = text.replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
  const numeric = asciiDigits.match(/(\d{1,2})\s*(?::|٫)\s*(\d{1,2})/u);
  let hour: number | null = null;
  let minute = 0;
  if (numeric) { hour = Number(numeric[1]); minute = Number(numeric[2]); }
  else if (/ربع/u.test(text)) {
    const h = parseRailNumber(text.replace(/ربع|و/g, ' ').replace(/صبح|ظهر|عصر|شب/g, '').trim());
    hour = h; minute = /سه\s*ربع/u.test(text) ? 45 : 15;
  } else if (/نیم/u.test(text)) {
    hour = parseRailNumber(text.replace(/نیم|و/g, ' ').replace(/صبح|ظهر|عصر|شب/g, '').trim()); minute = 30;
  } else {
    const clean = text.replace(/دقیقه|ساعت|صبح|ظهر|عصر|شب/g, ' ').trim();
    const tokens = clean.split(/\s+/).filter((token) => token && token !== 'و');
    const firstPart = tokens.length === 2 ? parseRailNumber(tokens[0]) : null;
    const secondPart = tokens.length === 2 ? parseRailNumber(tokens[1]) : null;
    const twoPartClock = tokens.length === 2 && firstPart !== null && secondPart !== null &&
      firstPart <= 23 && secondPart <= 59 && !(firstPart === 20 && secondPart < 10);
    const hasMinuteCue = /دقیقه/u.test(text) || tokens.length >= 3 || twoPartClock;
    if (hasMinuteCue) {
      let hourLength = 1;
      if (['بیست'].includes(tokens[0]) && tokens[1] && NUMBER_WORDS[tokens[1]] !== undefined && NUMBER_WORDS[tokens[1]] < 10) hourLength = 2;
      const h = parseRailNumber(tokens.slice(0, hourLength).join(' '));
      const m = parseRailNumber(tokens.slice(hourLength).join(' '));
      hour = h; minute = m ?? 0;
    } else {
      hour = parseRailNumber(clean);
    }
  }
  if (hour === null || !Number.isFinite(hour) || !Number.isFinite(minute) || hour < 0 || minute < 0 || minute > 59) return null;
  if (period === 'عصر' || period === 'شب') { if (hour > 0 && hour < 12) hour += 12; }
  else if (period === 'ظهر' && hour > 0 && hour < 12) hour += 12;
  else if (period === 'صبح' && hour === 12) hour = 0;
  if (hour > 23) return null;
  return String(hour).padStart(2, '0')+':'+String(minute).padStart(2, '0');
}
