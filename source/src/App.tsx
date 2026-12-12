import { useEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { registerPlugin } from '@capacitor/core';
import type { WorkSheet } from 'xlsx';
import { AlertTriangle, Archive, ArrowLeftRight, BarChart3, CalendarDays, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, Clock3, Download, EllipsisVertical, FileChartColumn, FileImage, FileSpreadsheet, FileText, Hash, Home, Printer, Info, Pencil, Plus, RotateCcw, Save, Search, Settings, Share2, ShieldCheck, Trash2, Sparkles, TimerReset, TrainFront, Upload, UserRound, Utensils, Mic, X } from 'lucide-react';
import { jalaliDayNumber, jalaliMonthLength, jalaliMonthStartOffset, parseJalaliDate, todayJalali, toEnglishDigits } from './dateUtils';
import FoodPlan from './FoodPlan';
import BrakePercentage from './BrakePercentage';
import SiemensColdDouble from './SiemensColdDouble';
import AtcMiddleBlock from './AtcMiddleBlock';
import PersistentImage from './PersistentImage';

type Month = { id: string; name: string; order: number; createdAt: number; startMonth?: number; startYear?: number; endMonth?: number; endYear?: number; needsReview?: boolean };
type Service = { id: string; monthId: string; number: number; createdAt: number; kind: 'passenger' | 'duty'; dutyType: 'دپو' | 'مانور' | ''; colleague: string; startDate: string; startTrain: string; startReserved: boolean; startTime: string; startDiesel: string; endDate: string; endTrain: string; endReserved: boolean; endTime: string; endDiesel: string; workDuration: string; belowRest: string; foodCount: number; foodEligible?: boolean; notes: string; manual: boolean };
type Leave = { id: string; monthId: string; date: string };
type Store = { months: Month[]; services: Service[]; leaves: Leave[]; numberingVersion?: number };
type ReportRow = { kind: 'service'; service: Service; date: string } | { kind: 'leave'; leave: Leave; date: string };
type Page = 'home' | 'months' | 'choose-service' | 'form' | 'list' | 'report' | 'backup' | 'creator' | 'leave' | 'seer' | 'food' | 'brake' | 'siemens-cold-double' | 'atc-middle-block' | 'settings' | 'payesh' | 'wrs-converter';
type ModalKind = 'month' | 'rename' | 'delete-month' | 'delete-service' | 'confirm-delete' | 'date' | 'leave-date' | 'time' | 'report-date' | 'print-settings' | 'restore-choice' | null;
type ReportInfo = { fullName: string; personalCode: string; fromDate: string; toDate: string };
type OutputKind = 'excel' | 'pdf' | 'jpg';
type NoticeKind = 'success' | 'error' | 'warning' | 'info';
type Notice = { message: string; kind: NoticeKind };
type PrintColumnKey = 'serviceNumber' | 'date' | 'colleague' | 'startTrain' | 'startTime' | 'endTrain' | 'endTime' | 'workDuration' | 'belowRest' | 'notes';
type PrintColumn = { key: PrintColumnKey; label: string; width: number };
type BackupFile = { fileType: 'Service Register Backup'; formatVersion: 1; createdAt: string; appVersion: string; months: Array<{ month: Month; services: Service[]; leaves?: Leave[] }> };
type RestoreMode = 'merge' | 'replace' | 'skip';
type PendingDeletion = { kind: 'leave'; id: string } | { kind: 'report'; field: 'fullName' | 'personalCode' };

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const STORAGE_KEY = 'service-register-data';
const REMOTE_HOME_LOGO_CONFIG_URL = 'https://sajadrajabi.s3.ir-central1.arvanstorage.ir/logo.json';
const REMOTE_HOME_LOGO_IMAGE_BASE_URL = 'https://sajadrajabi.s3.ir-central1.arvanstorage.ir/';
type CachedRemoteHomeLogo = { blob: Blob; version: number; image: string; savedAt: number };
const REMOTE_HOME_LOGO_DB_NAME = 'seyrbook-remote-home-logo';
const REMOTE_HOME_LOGO_DB_STORE = 'logos';
const REMOTE_HOME_LOGO_DB_KEY = 'latest';

function openRemoteHomeLogoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('Persistent logo storage is unavailable')); return; }
    const request = indexedDB.open(REMOTE_HOME_LOGO_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(REMOTE_HOME_LOGO_DB_STORE)) db.createObjectStore(REMOTE_HOME_LOGO_DB_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open logo storage'));
  });
}

async function readCachedRemoteHomeLogo(): Promise<CachedRemoteHomeLogo | null> {
  const db = await openRemoteHomeLogoDb();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(REMOTE_HOME_LOGO_DB_STORE, 'readonly').objectStore(REMOTE_HOME_LOGO_DB_STORE).get(REMOTE_HOME_LOGO_DB_KEY);
      request.onsuccess = () => {
        const value = request.result as CachedRemoteHomeLogo | undefined;
        if (value === undefined) {
          resolve(null);
          return;
        }
        if (
          !value ||
          typeof value !== 'object' ||
          !(value.blob instanceof Blob) ||
          !Number.isSafeInteger(value.version) ||
          typeof value.image !== 'string' ||
          typeof value.savedAt !== 'number'
        ) {
          reject(new Error('Cached logo record is corrupted'));
          return;
        }
        resolve(value);
      };
      request.onerror = () => reject(request.error || new Error('Could not read cached logo'));
    });
  } finally { db.close(); }
}

async function saveCachedRemoteHomeLogo(value: CachedRemoteHomeLogo): Promise<void> {
  const db = await openRemoteHomeLogoDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(REMOTE_HOME_LOGO_DB_STORE, 'readwrite');
      transaction.objectStore(REMOTE_HOME_LOGO_DB_STORE).put(value, REMOTE_HOME_LOGO_DB_KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Could not save logo'));
      transaction.onabort = () => reject(transaction.error || new Error('Logo save was aborted'));
    });
  } finally { db.close(); }
}

async function clearCachedRemoteHomeLogos(): Promise<void> {
  const db = await openRemoteHomeLogoDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(REMOTE_HOME_LOGO_DB_STORE, 'readwrite');
      transaction.objectStore(REMOTE_HOME_LOGO_DB_STORE).clear();
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Could not clear cached logos'));
      transaction.onabort = () => reject(transaction.error || new Error('Logo cache clearing was aborted'));
    });
  } finally { db.close(); }
}

async function validateRemoteHomeLogoBlob(blob: Blob): Promise<void> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    await new Promise<void>((resolve, reject) => {
      const candidate = new Image();
      candidate.onload = () => candidate.naturalWidth > 0 && candidate.naturalHeight > 0 ? resolve() : reject(new Error('Invalid logo image'));
      candidate.onerror = () => reject(new Error('Logo image could not be loaded'));
      candidate.src = objectUrl;
    });
  } finally { URL.revokeObjectURL(objectUrl); }
}

const PRINT_SETTINGS_KEY = 'service-register-print-settings';
const SHOW_DIESEL_FIELDS_KEY = 'service-register-show-diesel-fields';
const BACKUP_FILE_TYPE = 'Service Register Backup';
const BACKUP_FORMAT_VERSION = 1;
const REQUIRED_REST_MINUTES = 1440;
const REST_INCOMPLETE_MESSAGE = 'برای محاسبه زیر استراحت، اطلاعات زمانی سرویس قبلی کامل نیست.';
const MONTH_NAMES = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const PRINT_COLUMNS: PrintColumn[] = [{ key: 'serviceNumber', label: 'شماره سرویس', width: 9 }, { key: 'date', label: 'تاریخ', width: 13 }, { key: 'colleague', label: 'نام همکار', width: 18 }, { key: 'startTrain', label: 'کد قطار رفت', width: 13 }, { key: 'startTime', label: 'ساعت قطار رفت', width: 14 }, { key: 'endTrain', label: 'کد قطار برگشت', width: 13 }, { key: 'endTime', label: 'ساعت قطار برگشت', width: 14 }, { key: 'workDuration', label: 'جمع ساعت کار', width: 14 }, { key: 'belowRest', label: 'زیر استراحت', width: 14 }, { key: 'notes', label: 'توضیحات', width: 28 }];
const DEFAULT_PRINT_COLUMNS = PRINT_COLUMNS.map((column) => column.key);
const SERVICES_PER_REPORT_PAGE = 25;
const A4_LANDSCAPE_WIDTH_MM = 297;
const A4_LANDSCAPE_HEIGHT_MM = 210;
const REPORT_MARGIN_MM = 5;
const EXCEL_MARGIN_INCH = REPORT_MARGIN_MM / 25.4;
const toFa = (value: unknown) => String(value ?? '').replace(/[0-9]/g, (digit) => FA_DIGITS[Number(digit)]);
const digitsOnly = (value: string) => toEnglishDigits(value).replace(/[^0-9]/g, '');
const makeId = () => crypto.randomUUID();
const normalizeName = (value: string) => value.trim().replace(/\s+/g, ' ');
const normalizeSearch = (value: string) => toEnglishDigits(value).replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').toLowerCase().trim();
const validTime = (value: string) => /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(toEnglishDigits(value));
const safeFilePart = (value: string) => value.trim().replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/\s+/g, ' ').replace(/[. ]+$/g, '');
const VOICE_MARKERS = ['شماره قطار برگشت','کد قطار برگشت','ساعت قطار برگشت','ساعت برگشت','قطار برگشت','تاریخ برگشت','تاریخ پایان','شماره قطار رفت','کد قطار رفت','ساعت قطار رفت','ساعت رفت','قطار رفت','قطار زوج','قطار فرد','کد قطار','شماره قطار','قطار','نام همکار','اسم همکار','همکارم','همکار','تاریخ امروز','تاریخ شروع','تاریخ رفت','ساعت شروع','ساعت پایان','توضیحات','یادداشت'];
const FA_NUMBER_WORDS: Record<string, number> = {'صفر':0,'یک':1,'یه':1,'دو':2,'سه':3,'چهار':4,'پنج':5,'شش':6,'شیش':6,'هفت':7,'هشت':8,'نه':9,'ده':10,'یازده':11,'دوازده':12,'سیزده':13,'چهارده':14,'پانزده':15,'شانزده':16,'شونزده':16,'هفده':17,'هجده':18,'هیجده':18,'نوزده':19,'بیست':20,'سی':30,'چهل':40,'پنجاه':50,'شصت':60,'هفتاد':70,'هشتاد':80,'نود':90,'صد':100,'یکصد':100,'دویست':200,'سیصد':300,'چهارصد':400,'پانصد':500,'ششصد':600,'هفتصد':700,'هشتصد':800,'نهصد':900,'هزار':1000};
function voiceNumber(value: string): number | null { const raw=toEnglishDigits(value).trim(); if(/^\d+$/.test(raw)) return Number(raw); const words=raw.replace(/[،,]/g,' ').replace(/و/g,' ').split(/\s+/).filter(Boolean); if(!words.length || words.some((word)=>FA_NUMBER_WORDS[word]===undefined)) return null; return words.reduce((total,word)=>total+FA_NUMBER_WORDS[word],0); }
function voiceTime(value: string): string | null { const raw=toEnglishDigits(value).trim(); const m=raw.match(/(\d{1,2})\s*[:٫]\s*(\d{1,2})/); let hour:number, minute=0; if(m){hour=Number(m[1]);minute=Number(m[2]);} else { const words=raw.replace(/[،,]/g,' ').replace(/و/g,' ').split(/\s+/).filter(Boolean); const nums=words.map((word)=>/^\d+$/.test(word)?Number(word):FA_NUMBER_WORDS[word]).filter((n):n is number=>n!==undefined); if(!nums.length)return null; hour=nums[0]; minute=nums.slice(1).reduce((a,b)=>a+b,0); } if(hour<0||hour>23||minute<0||minute>59)return null; return String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0'); }
function voiceCode(value: string): string { const cleaned=value.replace(/^(?:زوج|فرد)\s*/,'').replace(/(?:رو\s*)?(?:بردم|برده|بردیم).*$/,'').replace(/[،,.]/g,' ').trim(); const n=voiceNumber(cleaned); return n===null ? toFa(toEnglishDigits(cleaned).replace(/\D/g,'')) : toFa(n); }

function applyVoiceCommand(current: Service, spoken: string): Service {
  const text=spoken.replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\\s،,]+/g,' ').trim();
  if(!text)return current;
  const markers=[...VOICE_MARKERS].sort((a,b)=>b.length-a.length);
  const re=new RegExp('(^|\\\\s)('+markers.join('|')+')(?=\\\\s|$)','g');
  const found=[...text.matchAll(re)];
  if(!found.length)return current;
  const next={...current};
  for(let i=0;i<found.length;i++){
    const match=found[i], marker=match[2];
    const start=(match.index||0)+match[0].length;
    const end=i+1<found.length?(found[i+1].index||text.length):text.length;
    let value=text.slice(start,end).replace(/^[\\s:：،-]+|[\\s،]+$/g,'').trim();
    if(['همکار','همکارم','نام همکار','اسم همکار'].includes(marker)){
      value=value.replace(/^(?:(?:آقای|اقای|آقا|جناب|خانم|سرکار خانم)\\s*)+/,'').trim();
      if(value)next.colleague=value;
    } else if(marker==='تاریخ امروز') {
      const d=new Date().toLocaleDateString('en-CA-u-ca-persian');
      const parts=d.split('/');
      if(parts.length===3)next.startDate=toFa(parts.join('/'));
    } else if(['تاریخ رفت','تاریخ شروع'].includes(marker)) {
      if(value && parseJalaliDate(value))next.startDate=value;
    } else if(['تاریخ برگشت','تاریخ پایان'].includes(marker)) {
      if(value && parseJalaliDate(value))next.endDate=value;
    } else if(['کد قطار رفت','شماره قطار رفت','قطار رفت','قطار زوج','قطار فرد','کد قطار','شماره قطار','قطار'].includes(marker)) {
      const code=voiceCode(value); if(code){next.startTrain=code;next.startReserved=false;}
    } else if(['کد قطار برگشت','شماره قطار برگشت','قطار برگشت'].includes(marker)) {
      if(value){next.endTrain=voiceCode(value);next.endReserved=false;}
    } else if(['ساعت قطار رفت','ساعت رفت','ساعت شروع'].includes(marker)) {
      const t=voiceTime(value); if(t)next.startTime=toFa(t);
    } else if(['ساعت قطار برگشت','ساعت برگشت','ساعت پایان'].includes(marker)) {
      const t=voiceTime(value); if(t)next.endTime=toFa(t);
    } else if(marker==='توضیحات'||marker==='یادداشت') {
      if(value)next.notes=(next.notes+' '+value).trim();
    }
  }
  if(!next.manual)next.workDuration=workDuration(next.startDate,next.startTime,next.endDate,next.endTime);
  return next;
}
const OUTPUT_HISTORY_KEY = 'seerbook-report-output-history';
const SAVED_NAMES_KEY = 'seerbook-report-names';
const SAVED_CODES_KEY = 'seerbook-report-codes';
const REPORT_IDENTITY_KEY = 'seerbook-report-identity';
type ReportIdentity = Pick<ReportInfo, 'fullName' | 'personalCode'>;
const REPORT_NAME_KEY = 'seerbook-report-saved-name';
const REPORT_CODE_KEY = 'seerbook-report-saved-code';
const MANUAL_PRINT_SUMMARY_KEY = 'seerbook-manual-print-summary';
const SHOW_PRINT_SUMMARY_KEY = 'seerbook-show-print-summary';
function loadSavedReportField(field: 'fullName' | 'personalCode'): string {
  try {
    const own = localStorage.getItem(field === 'fullName' ? REPORT_NAME_KEY : REPORT_CODE_KEY);
    if (own !== null) return own;
    const legacy = loadReportIdentity();
    if (legacy) return legacy[field];
    const values = readSavedValues(field === 'fullName' ? SAVED_NAMES_KEY : SAVED_CODES_KEY);
    return values.length === 1 ? values[0] : '';
  } catch { return ''; }
}
function loadShowDieselFields(): boolean { try { return localStorage.getItem(SHOW_DIESEL_FIELDS_KEY) === 'true'; } catch { return false; } }
function loadManualPrintSummary(): boolean { try { const current = localStorage.getItem(SHOW_PRINT_SUMMARY_KEY); if (current !== null) return current === 'true'; const old = localStorage.getItem(MANUAL_PRINT_SUMMARY_KEY); return old === null ? true : old !== 'true'; } catch { return true; } }
function loadReportIdentity(): ReportIdentity | null {
  try {
    const raw = localStorage.getItem(REPORT_IDENTITY_KEY);
    if (raw !== null) {
      const value: unknown = JSON.parse(raw);
      if (value && typeof value === 'object') {
        const identity = value as Partial<ReportIdentity>;
        if (typeof identity.fullName === 'string' && typeof identity.personalCode === 'string' && identity.fullName.trim() && identity.personalCode.trim()) return { fullName: identity.fullName, personalCode: identity.personalCode };
      }
      return null;
    }
    // Only migrate unambiguous legacy data; separate multi-value lists do not record which name belongs to which code.
    const names = readSavedValues(SAVED_NAMES_KEY);
    const codes = readSavedValues(SAVED_CODES_KEY);
    return names.length === 1 && codes.length === 1 ? { fullName: names[0], personalCode: codes[0] } : null;
  } catch { return null; }
}
function readSavedValues(key: string): string[] { try { const value: unknown = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && !!item.trim()) : []; } catch { return []; } }
function outputTimeSuffix(date: Date): string { const pad = (value: number, size = 2) => String(value).padStart(size, '0'); return toFa(`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}-${pad(date.getMilliseconds(), 3)}`); }
function readOutputHistory(): string[] { try { const saved: unknown = JSON.parse(localStorage.getItem(OUTPUT_HISTORY_KEY) || '[]'); return Array.isArray(saved) ? saved.filter((item): item is string => typeof item === 'string') : []; } catch { return []; } }
const emptyReportInfo = (): ReportInfo => ({ fullName: '', personalCode: '', fromDate: '', toDate: '' });
function emptyService(monthId: string, number: number): Service { return { id: makeId(), monthId, number, createdAt: Date.now(), kind: 'passenger', dutyType: '', colleague: '', startDate: '', startTrain: '', startTime: '', startDiesel: '', endDate: '', endTrain: '', endTime: '', endDiesel: '', workDuration: '', belowRest: '', foodCount: 0, foodEligible: false, notes: '', manual: false, startReserved: false, endReserved: false }; }
function absoluteMinutes(date: string, time: string): number | null { const parsed = parseJalaliDate(date); const parts = toEnglishDigits(time).split(':').map(digitsOnly).map(Number); if (!parsed || parts.length !== 2 || !validTime(time) || parts.some(Number.isNaN)) return null; return jalaliDayNumber(parsed.year, parsed.month, parsed.day) * 1440 + parts[0] * 60 + parts[1]; }
function formatMinutes(value: number): string { const minutes = Math.max(0, Math.trunc(value)); return toFa(`${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`); }
function parseDuration(value: string): number { const parts = toEnglishDigits(value).split(':').map(digitsOnly).map(Number); return parts.length === 2 && !parts.some(Number.isNaN) ? parts[0] * 60 + parts[1] : 0; }
function workDuration(startDate: string, startTime: string, endDate: string, endTime: string): string { const start = absoluteMinutes(startDate, startTime); const end = absoluteMinutes(endDate, endTime); return start !== null && end !== null && end >= start ? formatMinutes(end - start) : ''; }
function dutyFoodCount(service: Pick<Service, 'kind' | 'dutyType' | 'startDate' | 'startTime' | 'endDate' | 'endTime'>): number { if (service.kind !== 'duty') return 0; if (service.dutyType === 'مانور') return 1; if (service.dutyType !== 'دپو') return 0; const start = absoluteMinutes(service.startDate, service.startTime); const end = absoluteMinutes(service.endDate, service.endTime); if (start === null || end === null || end <= start) return 0; return toEnglishDigits(service.startTime) === '21:00' && toEnglishDigits(service.endTime) === '07:00' && end - start === 600 ? 1 : 0; }
function isIncomplete(service: Service): boolean { if (!service.colleague || !service.startDate || !validTime(service.startTime) || !service.endDate || !validTime(service.endTime) || !service.workDuration) return true; const start = absoluteMinutes(service.startDate, service.startTime); const end = absoluteMinutes(service.endDate, service.endTime); if (start === null || end === null || end < start) return true; return service.kind === 'duty' ? !service.dutyType : (!service.startReserved && !service.startTrain) || (!service.endReserved && !service.endTrain); }
function trainDisplay(service: Service, direction: 'start' | 'end'): string { return direction === 'start' ? (service.startReserved ? 'رزرو' : service.startTrain) : (service.endReserved ? 'رزرو' : service.endTrain); }
function sortMonthsNewestFirst(months: Month[]): Month[] { return [...months].sort((a, b) => b.createdAt - a.createdAt || b.order - a.order); }
function compareServices(a: Service, b: Service): number { const startA = absoluteMinutes(a.startDate, a.startTime); const startB = absoluteMinutes(b.startDate, b.startTime); if (startA !== null && startB !== null && startA !== startB) return startA - startB; if (startA === null && startB !== null) return 1; if (startA !== null && startB === null) return -1; return a.createdAt - b.createdAt || a.id.localeCompare(b.id); }
function orderAndRecalculate(services: Service[]): Service[] {
  // شماره هر سرویس پس از تخصیص ثابت می‌ماند؛ مرتب‌سازی زمانی فقط برای محاسبه زیر استراحت است.
  const chronological = [...services].sort(compareServices);
  const updated = new Map<string, Service>();
  chronological.forEach((service, index) => {
    const start = absoluteMinutes(service.startDate, service.startTime);
    const previous = chronological[index - 1];
    const previousStart = previous ? absoluteMinutes(previous.startDate, previous.startTime) : null;
    const previousEnd = previous ? absoluteMinutes(previous.endDate, previous.endTime) : null;
    let rest = '۰۰:۰۰';
    if (service.kind === 'duty') rest = '۰۰:۰۰';
    else if (start === null) rest = '';
    else if (previous && (previousStart === null || previousEnd === null || previousEnd < previousStart || previousEnd > start)) rest = '';
    else if (previous?.kind === 'duty') rest = '۰۰:۰۰';
    else if (previous) rest = formatMinutes(Math.max(0, REQUIRED_REST_MINUTES - (start - previousEnd!)));
    updated.set(service.id, { ...service, belowRest: rest });
  });
  return services.map((service) => updated.get(service.id) || service);
}
function renumberServicesByMonth(services: Service[]): Service[] {
  const originalIndex = new Map(services.map((service, index) => [service.id, index]));
  const byMonth = new Map<string, Service[]>();
  services.forEach((service) => byMonth.set(service.monthId, [...(byMonth.get(service.monthId) || []), service]));
  const numberById = new Map<string, number>();
  byMonth.forEach((items) => items
    .sort((a, b) => a.number - b.number || a.createdAt - b.createdAt || (originalIndex.get(a.id) || 0) - (originalIndex.get(b.id) || 0))
    .forEach((service, index) => numberById.set(service.id, index + 1)));
  return services.map((service) => ({ ...service, number: numberById.get(service.id) || 1 }));
}
function migrateStore(raw: unknown): Store { if (!raw || typeof raw !== 'object') return { months: [], services: [], leaves: [], numberingVersion: 5 }; const source = raw as { months?: unknown[]; services?: unknown[]; leaves?: unknown[]; numberingVersion?: unknown }; const months = Array.isArray(source.months) ? source.months.map((item, index) => { const month = item as Partial<Month>; return { id: String(month.id || makeId()), name: String(month.name || ''), order: Number.isFinite(month.order) ? Number(month.order) : index, createdAt: Number(month.createdAt || Date.now() + index), startMonth: Number(month.startMonth) || undefined, startYear: Number(month.startYear) || undefined, endMonth: Number(month.endMonth) || undefined, endYear: Number(month.endYear) || undefined, needsReview: month.needsReview === true }; }) .sort((a, b) => a.createdAt - b.createdAt || a.order - b.order) : []; const services = Array.isArray(source.services) ? source.services.map((item, index) => { const service = item as Partial<Service>; return { ...emptyService(String(service.monthId || ''), Number(service.number || index + 1)), ...service, kind: service.kind === 'duty' ? 'duty' : 'passenger', dutyType: service.dutyType === 'دپو' || service.dutyType === 'مانور' ? service.dutyType : '', id: String(service.id || makeId()), monthId: String(service.monthId || ''), number: Number(service.number || index + 1), createdAt: Number(service.createdAt || Date.now() + index), manual: Boolean(service.manual), startReserved: service.startReserved === true, endReserved: service.endReserved === true, foodCount: Number.isFinite(Number(service.foodCount)) ? Number(service.foodCount) : dutyFoodCount({ ...emptyService(String(service.monthId || ''), Number(service.number || index + 1)), ...service, kind: service.kind === 'duty' ? 'duty' : 'passenger', dutyType: service.dutyType === 'دپو' || service.dutyType === 'مانور' ? service.dutyType : '' } as Service), foodEligible: typeof service.foodEligible === 'boolean' ? service.foodEligible : Number(service.foodCount || 0) > 0 } as Service; }) : []; const needsMonthlyNumberMigration = Number(source.numberingVersion) < 3; const numberedServices = needsMonthlyNumberMigration ? (() => { const numberById = new Map<string, number>(); const byMonth = new Map<string, Service[]>(); services.forEach((service) => byMonth.set(service.monthId, [...(byMonth.get(service.monthId) || []), service])); byMonth.forEach((items) => items.sort((a, b) => a.createdAt - b.createdAt).forEach((service, index) => numberById.set(service.id, index + 1))); return services.map((service) => ({ ...service, number: numberById.get(service.id) || 1 })); })() : services; const monthIds = new Set(months.map((month) => month.id)); const leaves: Leave[] = Array.isArray(source.leaves) ? source.leaves.filter(isLeave).filter((leave) => monthIds.has(leave.monthId)) : []; return { months, services: orderAndRecalculate(renumberServicesByMonth(numberedServices)), leaves, numberingVersion: 5 }; }
function loadStore(): Store { try { return migrateStore(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')); } catch { return { months: [], services: [], leaves: [], numberingVersion: 5 }; } }
function loadPrintColumns(): PrintColumnKey[] { try { const saved = JSON.parse(localStorage.getItem(PRINT_SETTINGS_KEY) || 'null'); if (!Array.isArray(saved)) return DEFAULT_PRINT_COLUMNS; return PRINT_COLUMNS.map((column) => column.key).filter((key) => saved.includes(key)); } catch { return DEFAULT_PRINT_COLUMNS; } }
function isMonth(value: unknown): value is Month { if (!value || typeof value !== 'object') return false; const item = value as Partial<Month>; return typeof item.id === 'string' && Boolean(item.id) && typeof item.name === 'string' && Boolean(item.name.trim()) && Number.isFinite(item.order) && Number.isFinite(item.createdAt); }
function isService(value: unknown): value is Service { if (!value || typeof value !== 'object') return false; const item = value as Partial<Service>; return typeof item.id === 'string' && Boolean(item.id) && typeof item.monthId === 'string' && Number.isFinite(item.number) && Number.isFinite(item.createdAt) && ['colleague', 'startDate', 'startTrain', 'startTime', 'endDate', 'endTrain', 'endTime', 'workDuration', 'belowRest', 'notes'].every((key) => typeof item[key as keyof Service] === 'string') && typeof item.manual === 'boolean' && (item.kind === undefined || item.kind === 'passenger' || item.kind === 'duty') && (item.dutyType === undefined || item.dutyType === '' || item.dutyType === 'دپو' || item.dutyType === 'مانور') && (item.startReserved === undefined || typeof item.startReserved === 'boolean') && (item.endReserved === undefined || typeof item.endReserved === 'boolean'); }
function isLeave(value: unknown): value is Leave { if (!value || typeof value !== 'object') return false; const item = value as Partial<Leave>; return typeof item.id === 'string' && Boolean(item.id) && typeof item.monthId === 'string' && typeof item.date === 'string' && Boolean(parseJalaliDate(item.date)); }
function parseBackupFile(raw: unknown): BackupFile { if (!raw || typeof raw !== 'object') throw new Error('فایل انتخاب‌شده پشتیبان برنامه ثبت سرویس نیست.'); const backup = raw as Partial<BackupFile>; if (backup.fileType !== BACKUP_FILE_TYPE) throw new Error('فایل انتخاب‌شده پشتیبان برنامه ثبت سرویس نیست.'); if (backup.formatVersion !== BACKUP_FORMAT_VERSION) throw new Error('نسخه این فایل پشتیبان در برنامه فعلی پشتیبانی نمی‌شود.'); if (!Array.isArray(backup.months) || !backup.months.length) throw new Error('فایل پشتیبان ماه معتبری ندارد.'); const ids = new Set<string>(); backup.months.forEach((entry) => { if (!entry || !isMonth(entry.month) || !Array.isArray(entry.services) || entry.services.some((service) => !isService(service) || service.monthId !== entry.month.id) || (entry.leaves !== undefined && (!Array.isArray(entry.leaves) || entry.leaves.some((leave) => !isLeave(leave) || leave.monthId !== entry.month.id) || new Set(entry.leaves.map((leave) => toEnglishDigits(leave.date))).size !== entry.leaves.length))) throw new Error('ساختار ماه‌ها یا سرویس‌های فایل پشتیبان معتبر نیست.'); if (ids.has(entry.month.id)) throw new Error('فایل پشتیبان دارای شناسه ماه تکراری است.'); ids.add(entry.month.id); }); return backup as BackupFile; }
function backupDatePart(): string { const parts = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date()); const get = (type: Intl.DateTimeFormatPartTypes) => toEnglishDigits(parts.find((part) => part.type === type)?.value || ''); const year = get('year'); const month = get('month').padStart(2, '0'); const day = get('day').padStart(2, '0'); if (!parseJalaliDate(`${year}/${month}/${day}`)) throw new Error('تاریخ شمسی دستگاه در دسترس نیست.'); return toFa(`${year}-${month}-${day}`); }
function serviceSignature(service: Service): string { return [service.kind || 'passenger', service.dutyType || '', service.number, service.colleague, service.startDate, service.startTrain, service.startReserved === true, service.startTime, service.endDate, service.endTrain, service.endReserved === true, service.endTime, service.workDuration, service.notes].map(String).join('|'); }
function printCellValue(service: Service, key: PrintColumnKey): string { const startDay = parseJalaliDate(service.startDate); const endDay = parseJalaliDate(service.endDate); const dateLabel = service.kind === 'duty' && endDay && startDay && (endDay.year !== startDay.year || endDay.month !== startDay.month || endDay.day !== startDay.day) ? `${String(startDay.month).padStart(2, '0')}/${String(startDay.day).padStart(2, '0')} تا ${String(endDay.month).padStart(2, '0')}/${String(endDay.day).padStart(2, '0')}` : service.startDate; const values: Record<PrintColumnKey, string | number> = { serviceNumber: service.number, date: dateLabel, colleague: service.colleague, startTrain: service.kind === 'duty' ? `کشیک ${service.dutyType}` : trainDisplay(service, 'start'), startTime: service.startTime, endTrain: service.kind === 'duty' ? '' : trainDisplay(service, 'end'), endTime: service.endTime, workDuration: service.workDuration, belowRest: service.kind === 'duty' ? '' : service.belowRest , notes: service.notes }; return key === 'colleague' || key === 'notes' ? String(values[key] ?? '') : toFa(values[key] ?? ''); }
function printMonthDay(value: string): string { const parsed = parseJalaliDate(value); return parsed ? toFa(`${String(parsed.month).padStart(2, '0')}/${String(parsed.day).padStart(2, '0')}`) : toFa(value); }
function getStats(items: Service[], leaves: Leave[] = []) { return { count: items.length, passengerCount: items.filter((item) => item.kind !== 'duty').length, dutyCount: items.filter((item) => item.kind === 'duty').length, incomplete: items.filter(isIncomplete).length, leaveCount: leaves.length, foodCount: items.reduce((sum, item) => sum + (item.foodCount || 0), 0), work: formatMinutes(items.reduce((sum, item) => sum + parseDuration(item.workDuration), leaves.length * 480)), rest: formatMinutes(items.reduce((sum, item) => sum + parseDuration(item.belowRest), 0)) }; }
function reportRows(items: Service[], leaves: Leave[]): ReportRow[] { return [...items.map((service): ReportRow => ({ kind: 'service', service, date: service.startDate })), ...leaves.map((leave): ReportRow => ({ kind: 'leave', leave, date: leave.date }))].sort((a, b) => { const dateA = parseJalaliDate(a.date); const dateB = parseJalaliDate(b.date); const dayA = dateA ? jalaliDayNumber(dateA.year, dateA.month, dateA.day) : Number.MAX_SAFE_INTEGER; const dayB = dateB ? jalaliDayNumber(dateB.year, dateB.month, dateB.day) : Number.MAX_SAFE_INTEGER; if (dayA !== dayB) return dayA - dayB; const timeA = a.kind === 'service' ? absoluteMinutes(a.service.startDate, a.service.startTime) : null; const timeB = b.kind === 'service' ? absoluteMinutes(b.service.startDate, b.service.startTime) : null; if (timeA !== null && timeB !== null && timeA !== timeB) return timeA - timeB; if (a.kind !== b.kind) return a.kind === 'leave' ? -1 : 1; return (a.kind === 'service' ? a.service.createdAt : 0) - (b.kind === 'service' ? b.service.createdAt : 0) || (a.kind === 'service' ? a.service.id : a.leave.id).localeCompare(b.kind === 'service' ? b.service.id : b.leave.id); }); }
function splitReportPages(items: ReportRow[]): ReportRow[][] { const pages: ReportRow[][] = []; for (let index = 0; index < items.length; index += SERVICES_PER_REPORT_PAGE) pages.push(items.slice(index, index + SERVICES_PER_REPORT_PAGE)); return pages; }
function reportCellValue(row: ReportRow, key: PrintColumnKey, index: number): string { if (key === 'serviceNumber') return toFa(index + 1); if (row.kind === 'service') return printCellValue(row.service, key); if (key === 'date') return printMonthDay(row.leave.date); if (key === 'colleague' || key === 'notes') return 'مرخصی'; if (key === 'workDuration') return '۰۸:۰۰'; return ''; }
function getTodayLabel(): { weekday: string; day: string; month: string } { const parts = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { weekday: 'long', day: 'numeric', month: 'long' }).formatToParts(new Date()); const take = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || ''; return { weekday: take('weekday'), day: take('day'), month: take('month') }; }
function noticeKindFor(message: string): NoticeKind { if (/(موفق|آماده شد|کپی شد|ذخیره شد|ثبت شد|حذف شد|تغییر کرد|فراخوانی شد)/.test(message)) return 'success'; if (/(انجام نشد|خطا|الزامی|وجود ندارد|برقرار نیست|خالی است|معتبر نیست|پشتیبانی نمی‌شود)/.test(message)) return 'error'; if (/(ابتدا|انتخاب کنید|وارد کنید|ناقص|تذکر|حداقل)/.test(message)) return 'warning'; return 'info'; }
function Button({ children, onClick, kind = 'primary', testId, disabled, className = '' }: { children: React.ReactNode; onClick?: () => void; kind?: 'primary' | 'soft' | 'danger'; testId?: string; disabled?: boolean; className?: string }) { const palette = kind === 'danger' ? 'bg-red-50 text-red-700 hover:bg-red-100' : kind === 'soft' ? 'bg-blue-50 text-blue-800 hover:bg-blue-100' : 'bg-blue-700 text-white shadow-lg shadow-blue-200 hover:bg-blue-800'; return <button type="button" data-testid={testId} onClick={onClick} disabled={disabled} className={`min-h-11 rounded-2xl px-4 py-2 text-sm font-extrabold transition active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-40 ${palette} ${className}`}>{children}</button>; }
function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) { return <div className={`section-card p-4 sm:p-5 ${className}`}>{children}</div>; }
function BrandLogo({ src, onError, softReveal = false }: { src: string | null; onError?: () => void; softReveal?: boolean }) {
  if (softReveal) {
    return <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-[#12296b] bg-white">
      <style>{'@keyframes seyrbookLogoSoftReveal { from { opacity: 0; } to { opacity: 1; } }'}</style>
      {src
        ? <img key={src} src={src} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-contain" style={{ animation: 'seyrbookLogoSoftReveal 420ms ease-out both' }} onError={onError} />
        : <svg key="builtin-logo" aria-hidden="true" viewBox="0 0 100 60" className="absolute inset-0 h-full w-full bg-[#12296b] p-0" style={{ animation: 'seyrbookLogoSoftReveal 420ms ease-out both' }}><path d="M5 13 H66 Q76 13 81 23 L93 42 Q96 49 87 49 H77 Q70 49 69 42 H84 M5 49 H86" fill="none" stroke="#ffffff" strokeWidth="5.5" strokeLinecap="square" strokeLinejoin="round"/><path d="M76 42 H87" fill="none" stroke="#ffffff" strokeWidth="5.5" strokeLinecap="round"/></svg>}
    </div>;
  }
  return src
    ? <img src={src} alt="" aria-hidden="true" className="h-12 w-12 shrink-0 rounded-xl border border-[#12296b] bg-white object-contain" onError={onError} />
    : <svg aria-hidden="true" viewBox="0 0 100 60" className="h-12 w-12 shrink-0 rounded-xl border border-[#12296b] bg-[#12296b] p-0"><path d="M5 13 H66 Q76 13 81 23 L93 42 Q96 49 87 49 H77 Q70 49 69 42 H84 M5 49 H86" fill="none" stroke="#ffffff" strokeWidth="5.5" strokeLinecap="square" strokeLinejoin="round"/><path d="M76 42 H87" fill="none" stroke="#ffffff" strokeWidth="5.5" strokeLinecap="round"/></svg>;
}
function Header({ title, compact = false, logoSrc, onLogoError }: { title: string; back?: () => void; compact?: boolean; logoSrc: string | null; onLogoError: () => void }) {
  return <div className={`home-shell mx-auto w-full max-w-[390px] ${compact ? 'mb-3' : 'mb-6'} px-1`}>
    <header className="relative flex items-center justify-between gap-3 px-1 pt-1">
      <div className="flex min-w-0 items-center gap-2"><BrandLogo src={logoSrc} onError={onLogoError} /></div>
      <h1 className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-center text-xl font-black">{title}</h1>
    </header>
  </div>;
}
function BottomNavigation({ page, goHome, goServices, goAssistant }: { page: Page; goHome: () => void; goServices: () => void; goAssistant: () => void }) { const items = [{ key: 'home', label: 'خانه', icon: Home, action: goHome, active: page === 'home' }, { key: 'services', label: 'سرویس‌ها', icon: ClipboardList, action: goServices, active: page === 'list' || page === 'form' || page === 'months' || page === 'choose-service' }, { key: 'assistant', label: 'دستیار سیر', icon: Sparkles, action: goAssistant, active: page === 'seer' || page === 'food' || page === 'brake' || page === 'siemens-cold-double' || page === 'atc-middle-block' }] as const; return <nav aria-label="ناوبری اصلی" className="bottom-nav safe-bottom fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-3xl border-t border-blue-100 bg-white/95 px-2 pt-2 shadow-[0_-10px_30px_rgba(30,64,175,.08)] backdrop-blur-xl"><div className="grid grid-cols-3 gap-1">{items.map((item) => { const Icon = item.icon; return <button key={item.key} type="button" data-testid={'nav-' + item.key} onClick={item.action} className={'flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-1 text-[11px] font-bold transition active:scale-95 ' + (item.active ? 'bg-blue-50 text-blue-700' : 'text-slate-500 hover:bg-slate-50 hover:text-blue-700')}><Icon className={'h-5 w-5 ' + (item.active ? 'stroke-[2.5]' : '')} /><span className="max-w-full truncate">{item.label}</span></button>; })}</div></nav>; }
function Modal({ title, children, close, hideClose = false }: { title: string; children: React.ReactNode; close: () => void; hideClose?: boolean }) { return <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-900/45 p-3 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}><div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-[28px] bg-white p-4 shadow-2xl sm:p-5"><div className="mb-4 flex items-center justify-between gap-3"><b className="text-lg">{title}</b>{!hideClose && <button type="button" data-testid="close-modal" onClick={close} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl hover:bg-slate-100"><X className="h-5 w-5" /></button>}</div>{children}</div></div>; }
function Label({ children, required = false }: { children: React.ReactNode; required?: boolean }) { return <label className="field-label"><span>{children}</span>{required && <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-600">اجباری</span>}</label>; }
function Picker({ value, onClick, testId, clock = false, placeholder = 'انتخاب کنید', focusKey, smallText = false }: { value: string; onClick: () => void; testId: string; clock?: boolean; placeholder?: string; focusKey?: string; smallText?: boolean }) { return <button type="button" data-testid={testId} data-form-focus={focusKey} onClick={onClick} className="input justify-between text-right"><span className={`min-w-0 truncate ${value ? 'font-extrabold' : 'text-slate-400'} ${smallText ? 'text-xs' : ''}`}>{value || placeholder}</span>{clock ? <Clock3 className="h-5 w-5 shrink-0 text-blue-700" /> : <CalendarDays className="h-5 w-5 shrink-0 text-blue-700" />}</button>; }
function ActionMenu({ label, children, testId }: { label: string; children: React.ReactNode; testId: string }) {
  const menuRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const closeWhenOutside = (event: PointerEvent) => {
      const menu = menuRef.current;
      if (menu?.open && !menu.contains(event.target as Node)) menu.open = false;
    };
    document.addEventListener('pointerdown', closeWhenOutside);
    return () => document.removeEventListener('pointerdown', closeWhenOutside);
  }, []);
  return <details ref={menuRef} className="action-menu relative shrink-0"><summary data-testid={testId} aria-label={label} className="grid h-11 w-11 cursor-pointer list-none place-items-center rounded-xl text-slate-600 hover:bg-slate-100 active:bg-blue-50"><EllipsisVertical className="h-6 w-6" /></summary><div className="absolute left-0 top-[calc(100%+6px)] z-30 w-44 overflow-hidden rounded-2xl border border-slate-100 bg-white p-1.5 shadow-2xl">{children}</div></details>;
}
function MenuButton({ children, onClick, danger = false, testId }: { children: React.ReactNode; onClick: () => void; danger?: boolean; testId: string }) { return <button type="button" data-testid={testId} onClick={(event) => { const details = event.currentTarget.closest('details'); if (details) details.open = false; onClick(); }} className={`flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-right text-sm font-bold ${danger ? 'text-red-700 hover:bg-red-50' : 'text-slate-700 hover:bg-blue-50'}`}>{children}</button>; }
function focusNextServiceField(currentKey: string) { requestAnimationFrame(() => { const fields = Array.from(document.querySelectorAll<HTMLElement>('[data-form-focus]')).filter((field) => !field.hasAttribute('disabled') && field.offsetParent !== null); const index = fields.findIndex((field) => field.dataset.formFocus === currentKey); if (index >= 0) fields[index + 1]?.focus(); }); }

function TripCard({ kind, date, code, reserved, time, dieselNumber = '', showDiesel = false, dateClick, timeClick, codeChange, reservedChange, dieselChange }: { kind: 'رفت' | 'برگشت'; date: string; code: string; reserved: boolean; time: string; dieselNumber?: string; showDiesel?: boolean; dateClick: () => void; timeClick: () => void; codeChange: (value: string) => void; reservedChange: (value: boolean) => void; dieselChange?: (value: string) => void }) { const start = kind === 'رفت'; const prefix = start ? 'start' : 'end'; return <Card className="p-0"><div className="space-y-2 p-3"><div className="flex min-w-0 items-center gap-2"><div className="flex w-28 shrink-0 items-center gap-1 text-sm font-bold text-slate-700"><span>تاریخ {kind}</span>{start && <span className="rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] text-red-600">اجباری</span>}</div><Picker testId={`date-${kind}`} focusKey={`${prefix}-date`} value={date} onClick={dateClick} /></div><div className="flex min-w-0 items-center gap-2"><div className="w-28 shrink-0 text-sm font-bold text-slate-700">کد قطار {kind}</div><div className="flex min-w-0 flex-1 items-center gap-2"><input data-form-focus={`${prefix}-code`} data-testid={`code-${kind}`} inputMode="numeric" enterKeyHint="next" disabled={reserved} value={reserved ? '' : code} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); focusNextServiceField(`${prefix}-code`); } }} onChange={(event) => codeChange(event.target.value)} className="input min-w-0 flex-1 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 disabled:opacity-60" placeholder={reserved ? 'رزرو' : start ? 'مثلاً ۳۱۸' : 'مثلاً ۳۱۹'} /><label className={`reserve-option shrink-0 ${reserved ? 'reserve-option-selected' : ''}`}><input data-testid={`reserved-${kind}`} type="checkbox" checked={reserved} onChange={(event) => reservedChange(event.target.checked)} />رزرو</label></div></div>{reserved && <p data-testid={`reserved-hint-${kind}`} className="-mt-1 pe-28 text-xs leading-6 text-blue-800">لطفاً کد قطار رزرو را در توضیحات ثبت کنید</p>}<div className="flex min-w-0 items-center gap-2"><div className="w-28 shrink-0 text-sm font-bold text-slate-700">ساعت قطار {kind}</div><Picker testId={`time-${kind}`} focusKey={`${prefix}-time`} value={time} onClick={timeClick} clock /></div>{showDiesel && <div className="flex min-w-0 items-center gap-2"><div className="w-28 shrink-0 text-sm font-bold text-slate-700">شماره دیزل {kind}</div><input data-form-focus={`${prefix}-diesel`} data-testid={`diesel-${kind}`} inputMode="numeric" enterKeyHint="next" value={dieselNumber} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); focusNextServiceField(`${prefix}-diesel`); } }} onChange={(event) => dieselChange?.(toFa(digitsOnly(event.target.value)))} className="input min-w-0 flex-1" placeholder="شماره دیزل" /></div>}</div></Card>; }

function LocalDataWarning() { return <div className="flex min-w-0 items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-right text-sm leading-7 text-red-900"><AlertTriangle aria-hidden="true" className="mt-1 h-5 w-5 shrink-0 text-red-600" /><p className="min-w-0 break-words">توجه: اطلاعات ثبت‌شده در این برنامه در حافظه تلفن همراه شما ذخیره می‌شود و از فضای ابری استفاده نمی‌شود. مسئولیت حفظ و نگهداری اطلاعات بر عهده کاربر است و سازنده برنامه مسئولیتی در قبال از دست رفتن اطلاعات نخواهد داشت.</p></div>; }
// Keep app maintenance builds on the existing published version unless explicitly requested.

type SavedNativeFile = { fileName: string; mimeType: string; uri: string };
type NativeDownloadsPlugin = { saveFile(options: { fileName: string; mimeType: string; data: string }): Promise<{ saved: boolean; uri: string }>; openFile(options: { uri: string; mimeType: string }): Promise<{ opened: boolean }> };
const NativeDownloads = registerPlugin<NativeDownloadsPlugin>('NativeDownloads');
type NativeClipboardPlugin = { readText(): Promise<{ text: string }> };
const NativeClipboard = registerPlugin<NativeClipboardPlugin>('NativeClipboard');
type NativeSpeechRecognitionPlugin = { listen(): Promise<{ text: string }> };
const NativeSpeechRecognition = registerPlugin<NativeSpeechRecognitionPlugin>('NativeSpeechRecognition');
type NativeWidgetPlugin = {
  updateRemainingDays(options: { remainingDays: number }): Promise<void>;
  updateSummary(options: { passengerCount: number; workMinutes: number; monthName: string }): Promise<void>;
};
const NativeWidget = registerPlugin<NativeWidgetPlugin>('NativeWidget');
async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  return btoa(binary);
}


type WrsConvertedRow = { rowNumber: number; trainNumber: string; time: string; date: string; column9: string; column11: string; valid: boolean; error?: string };
function parseWrsPastedText(raw: string): WrsConvertedRow[] {
  const lines = raw.replace(/\r/g, '').split('\n').map((line) => line.trim()).filter(Boolean);
  const output: WrsConvertedRow[] = [];
  const english = (value: string) => toEnglishDigits(value).replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
  for (const line of lines) {
    const cells = line.includes('\t') ? line.split('\t').map((cell) => cell.trim()) : line.split(/\s{2,}/).map((cell) => cell.trim());
    const joined = cells.join(' ');
    if (/ردیف|شماره\s*قطار|کد\s*یکتا|منطقه/.test(joined) && !/^\s*[۰-۹0-9]+/.test(joined)) continue;
    if (cells.length < 12) continue;
    const rowNumber = Number(english(cells[0]).replace(/[^0-9]/g, ''));
    const trainNumber = english(cells[4]).replace(/[^0-9]/g, '');
    if (!Number.isFinite(rowNumber) || rowNumber <= 0 || !trainNumber) continue;
    const even = Number(trainNumber.slice(-1)) % 2 === 0;
    const timestamp = cells[even ? 9 : 11] || '';
    const normalized = english(timestamp);
    const timeMatch = normalized.match(/(?:^|\D)([0-2]?\d):([0-5]\d)(?:\D|$)/);
    const dateMatch = normalized.match(/(\d{4})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{1,2})/);
    const time = timeMatch ? toFa(timeMatch[1].padStart(2, '0') + ':' + timeMatch[2]) : '';
    const date = dateMatch ? toFa(dateMatch[2].padStart(2, '0') + '-' + dateMatch[3].padStart(2, '0')) : '';
    output.push({ rowNumber, trainNumber: toFa(trainNumber), time, date, column9: cells[8] || '', column11: cells[10] || '', valid: !!time && !!date, error: !time || !date ? 'تاریخ یا ساعت این ردیف قابل تشخیص نیست' : undefined });
  }
  return output;
}

function extractWrsReportTimestamp(raw: string): { time: string; date: string } | null {
  const normalized = toEnglishDigits(raw);
  const match = normalized.match(/تاریخ\s*تهیه\s*گزارش\s*[:：]?\s*(\d{1,2}:\d{2}:\d{2})[\s\t]+(\d{4}[\/.-]\d{1,2}[\/.-]\d{1,2})/);
  if (!match) return null;
  return { time: toFa(match[1]), date: toFa(match[2].replace(/[.-]/g, '/')) };
}

function wrsDisplayDate(value: string): string {
  const normalized = toEnglishDigits(value).trim();
  const match = normalized.match(/(?:\d{4}[\/.-])?(\d{1,2})[\/.-](\d{1,2})$/);
  return match ? toFa(match[1].padStart(2, '0') + '-' + match[2].padStart(2, '0')) : value;
}

function App() {
  const [showReleaseNotes, setShowReleaseNotes] = useState(() => { try { return localStorage.getItem('seyrbook-release-notes-seen') !== '1.1.0'; } catch { return true; } });
  const [store, setStore] = useState<Store>(loadStore); const [leaveMonthId, setLeaveMonthId] = useState(''); const [leaveDate, setLeaveDate] = useState(''); const [editingLeaveId, setEditingLeaveId] = useState<string | null>(null); const [page, setPage] = useState<Page>('home'); const [chooserFromList, setChooserFromList] = useState(false); const [monthAction, setMonthAction] = useState<'new' | 'list'>('new'); const [monthId, setMonthId] = useState(''); const [form, setForm] = useState<Service>(() => emptyService('', 1)); const [editing, setEditing] = useState(false); const [notice, setNoticeState] = useState<Notice | null>(null); const [modal, setModal] = useState<ModalKind>(null); const [monthName, setMonthName] = useState(''); const [activeMonth, setActiveMonth] = useState<Month | null>(null); const [serviceToDelete, setServiceToDelete] = useState<Service | null>(null); const [pendingDeletion, setPendingDeletion] = useState<PendingDeletion | null>(null); const [dateTarget, setDateTarget] = useState<'startDate' | 'endDate'>('startDate'); const [timeTarget, setTimeTarget] = useState<'startTime' | 'endTime' | 'workDuration'>('startTime'); const [search, setSearch] = useState(''); const [reportMonthId, setReportMonthId] = useState(''); const [savedName, setSavedName] = useState(loadSavedReportField('fullName')); const [savedCode, setSavedCode] = useState(loadSavedReportField('personalCode')); const [reportInfo, setReportInfo] = useState<ReportInfo>(() => ({ ...emptyReportInfo(), fullName: loadSavedReportField('fullName'), personalCode: loadSavedReportField('personalCode') })); const [manualPrintSummary, setManualPrintSummary] = useState(loadManualPrintSummary); const [reportDateTarget, setReportDateTarget] = useState<'fromDate' | 'toDate'>('fromDate'); const [outputKind, setOutputKind] = useState<OutputKind | null>(null); const [outputBusy, setOutputBusy] = useState(false); const [savedFileInfo, setSavedFileInfo] = useState<SavedNativeFile | null>(null); const [todayTick, setTodayTick] = useState(() => Date.now()); const [printColumns, setPrintColumns] = useState<PrintColumnKey[]>(loadPrintColumns); const [showDieselFields, setShowDieselFields] = useState(loadShowDieselFields); const [backupMonthIds, setBackupMonthIds] = useState<string[]>([]); const [pendingBackup, setPendingBackup] = useState<BackupFile | null>(null); const [homeCardIndex, setHomeCardIndex] = useState(0);
  const [remoteHomeLogoSrc, setRemoteHomeLogoSrc] = useState<string | null>(null); const [wrsPasteText, setWrsPasteText] = useState(''); const [wrsConvertedRows, setWrsConvertedRows] = useState<WrsConvertedRow[]>([]); const [wrsCompareMonthId, setWrsCompareMonthId] = useState(''); const [wrsCompareReady, setWrsCompareReady] = useState(false); const [wrsMonthPickerOpen, setWrsMonthPickerOpen] = useState(false); const [wrsGuideOpen, setWrsGuideOpen] = useState(false); const wrsGuideRef = useRef<HTMLDivElement>(null); useEffect(() => { if (!wrsGuideOpen) return; const closeGuideOnOutsideTap = (event: PointerEvent) => { if (event.target instanceof Node && !wrsGuideRef.current?.contains(event.target)) setWrsGuideOpen(false); }; document.addEventListener('pointerdown', closeGuideOnOutsideTap); return () => document.removeEventListener('pointerdown', closeGuideOnOutsideTap); }, [wrsGuideOpen]); const homeTouchStart = useRef<number | null>(null); const backupInputRef = useRef<HTMLInputElement>(null);
  const setNotice = (message: string, kind?: NoticeKind) => setNoticeState(message ? { message, kind: kind || noticeKindFor(message) } : null);
  const openReport = () => { setReportMonthId(''); setReportInfo({ ...emptyReportInfo(), fullName: savedName, personalCode: savedCode }); setOutputKind(null); setPage('report'); };
  const saveReportField = (field: 'fullName' | 'personalCode') => { const value = reportInfo[field].trim(); if (!value) return setNotice(field === 'fullName' ? 'نام و نام خانوادگی را وارد کنید.' : 'کد انحصاری را وارد کنید.', 'warning'); try { localStorage.setItem(field === 'fullName' ? REPORT_NAME_KEY : REPORT_CODE_KEY, value); if (field === 'fullName') setSavedName(value); else setSavedCode(value); setReportInfo((current) => ({ ...current, [field]: value })); setNotice(field === 'fullName' ? 'نام و نام خانوادگی ذخیره شد.' : 'کد انحصاری ذخیره شد.', 'success'); } catch { setNotice('ذخیره اطلاعات در این دستگاه ممکن نشد.', 'error'); } };
  const deleteReportField = (field: 'fullName' | 'personalCode') => { const value = field === 'fullName' ? savedName : savedCode; if (!value) return setNotice('اطلاعات ذخیره‌شده‌ای برای حذف وجود ندارد.', 'warning'); setPendingDeletion({ kind: 'report', field }); setModal('confirm-delete'); };
  const confirmPendingDeletion = () => { if (!pendingDeletion) return; if (pendingDeletion.kind === 'leave') { const id = pendingDeletion.id; updateStore((current) => ({ ...current, leaves: current.leaves.filter((item) => item.id !== id) })); if (editingLeaveId === id) { setEditingLeaveId(null); setLeaveDate(''); } setNotice('مرخصی حذف شد.', 'success'); } else { const field = pendingDeletion.field; try { localStorage.setItem(field === 'fullName' ? REPORT_NAME_KEY : REPORT_CODE_KEY, ''); if (field === 'fullName') setSavedName(''); else setSavedCode(''); setReportInfo((current) => ({ ...current, [field]: '' })); setNotice(field === 'fullName' ? 'نام حذف شد.' : 'کد انحصاری حذف شد.', 'success'); } catch { setNotice('حذف اطلاعات ذخیره‌شده در این دستگاه ممکن نشد.', 'error'); } } setPendingDeletion(null); setModal(null); };
  useEffect(() => {
    let active = true;
    const objectUrls: string[] = [];
    const controllers: AbortController[] = [];
    const REQUEST_TIMEOUT_MS = 15000;
    const MAX_CONFIG_BYTES = 32 * 1024;
    const MAX_LOGO_BYTES = 5 * 1024 * 1024;

    const showBlob = (blob: Blob) => {
      if (!active) return;
      const objectUrl = URL.createObjectURL(blob);
      objectUrls.push(objectUrl);
      setRemoteHomeLogoSrc(objectUrl);
    };
    const showSvg = () => {
      objectUrls.forEach((url) => URL.revokeObjectURL(url));
      objectUrls.length = 0;
      if (active) setRemoteHomeLogoSrc(null);
    };
    const fetchWithTimeout = async <T,>(url: string, readResponse: (response: Response) => Promise<T>): Promise<T> => {
      const controller = new AbortController();
      controllers.push(controller);
      const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
        return await readResponse(response);
      } finally {
        window.clearTimeout(timeout);
        const index = controllers.indexOf(controller);
        if (index >= 0) controllers.splice(index, 1);
      }
    };
    const isJsonContentType = (value: string | null) => {
      const type = (value || '').split(';', 1)[0].trim().toLowerCase();
      return type === 'application/json' || type.endsWith('+json');
    };
    const isImageContentType = (value: string | null) =>
      (value || '').split(';', 1)[0].trim().toLowerCase().startsWith('image/');

    const loadRemoteHomeLogo = async () => {
      try {
        const configText = await fetchWithTimeout(`${REMOTE_HOME_LOGO_CONFIG_URL}?_=${Date.now()}`, async (response) => {
          if (!response.ok) throw new Error(`Logo configuration request failed: ${response.status}`);
          if (!isJsonContentType(response.headers.get('content-type'))) throw new Error('Logo configuration response is not JSON');
          const configLength = Number(response.headers.get('content-length') || 0);
          if (configLength > MAX_CONFIG_BYTES) throw new Error('Logo configuration is too large');
          const text = await response.text();
          if (!text.trim() || new Blob([text]).size > MAX_CONFIG_BYTES) throw new Error('Logo configuration is empty or too large');
          return text;
        });

        let parsed: unknown;
        try {
          parsed = JSON.parse(configText);
        } catch {
          throw new Error('Logo configuration contains invalid JSON');
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Logo configuration must be a JSON object');
        const config = parsed as { version?: unknown; image?: unknown };

        if (typeof config.version !== 'number' || !Number.isSafeInteger(config.version) || config.version < 0) {
          throw new Error('Logo configuration version is invalid');
        }
        if (config.version === 0) {
          showSvg();
          try { await clearCachedRemoteHomeLogos(); } catch { /* The built-in logo remains visible. */ }
          return;
        }
        if (
          typeof config.image !== 'string' ||
          !config.image.trim() ||
          config.image !== config.image.trim() ||
          !/^[A-Za-z0-9._ ؀-ۿ-]+$/.test(config.image) ||
          config.image === '.' ||
          config.image === '..'
        ) {
          throw new Error('Logo image filename is invalid');
        }

        const cached = await readCachedRemoteHomeLogo();
        if (!active) return;
        if (cached && cached.version === config.version) {
          if (!(cached.blob instanceof Blob) || cached.blob.size <= 0 || cached.blob.size > MAX_LOGO_BYTES) {
            throw new Error('Cached logo is empty, oversized, or invalid');
          }
          await validateRemoteHomeLogoBlob(cached.blob);
          if (!active) return;
          showBlob(cached.blob);
          return;
        }

        const imageUrl = new URL(encodeURIComponent(config.image), REMOTE_HOME_LOGO_IMAGE_BASE_URL);
        imageUrl.searchParams.set('v', String(config.version));
        const blob = await fetchWithTimeout(imageUrl.toString(), async (imageResponse) => {
          if (!imageResponse.ok) throw new Error(`Logo image request failed: ${imageResponse.status}`);
          if (!isImageContentType(imageResponse.headers.get('content-type'))) throw new Error('Logo response is not an image');
          const imageLength = Number(imageResponse.headers.get('content-length') || 0);
          if (imageLength > MAX_LOGO_BYTES) throw new Error('Logo image is too large');
          return await imageResponse.blob();
        });
        if (!(blob instanceof Blob) || blob.size <= 0 || blob.size > MAX_LOGO_BYTES) {
          throw new Error('Downloaded logo is empty or oversized');
        }
        await validateRemoteHomeLogoBlob(blob);
        if (!active) return;

        // A logo is displayed only after it has been validated and safely saved.
        await saveCachedRemoteHomeLogo({ blob, version: config.version, image: config.image, savedAt: Date.now() });
        if (!active) return;
        showBlob(blob);
      } catch {
        // Any network, HTTP, JSON, image, timeout, or storage error falls back to Seyrbook's built-in logo.
        showSvg();
      }
    };

    void loadRemoteHomeLogo();
    return () => {
      active = false;
      controllers.forEach((controller) => controller.abort());
      objectUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);
  useEffect(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(store)), [store]);
  useEffect(() => {
    let active = true;
    const handleWidgetUrl = (url: string) => {
      try {
        const target = new URL(url).searchParams.get('target');
        if (target === 'register') {
          setMonthAction('new');
          const latestMonth = loadStore().months.slice().sort((a, b) => b.createdAt - a.createdAt || b.order - a.order)[0];
          if (latestMonth) {
            setMonthId(latestMonth.id);
            setChooserFromList(false);
            setPage('choose-service');
          } else {
            setPage('months');
          }
        } else if (target === 'home') setPage('home');
        else if (target === 'assistant') setPage('seer');
      } catch (error) { console.warn('نشانی ویجت سیربوک معتبر نیست:', error); }
    };
    void CapacitorApp.getLaunchUrl().then((launch) => { if (active && launch?.url) handleWidgetUrl(launch.url); }).catch(() => undefined);
    let removeListener: (() => void) | undefined;
    void CapacitorApp.addListener('appUrlOpen', ({ url }) => handleWidgetUrl(url)).then((listener) => {
      if (active) removeListener = () => { void listener.remove(); };
      else void listener.remove();
    });
    return () => { active = false; removeListener?.(); };
  }, []); useEffect(() => localStorage.setItem(PRINT_SETTINGS_KEY, JSON.stringify(printColumns)), [printColumns]); useEffect(() => { try { localStorage.setItem(SHOW_DIESEL_FIELDS_KEY, String(showDieselFields)); } catch { setNotice('ذخیره تنظیمات شماره دیزل ممکن نشد.', 'error'); } }, [showDieselFields]); useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNoticeState(null), 3000); return () => window.clearTimeout(timer); }, [notice]); useEffect(() => { const timer = window.setInterval(() => setTodayTick(Date.now()), 60000); return () => window.clearInterval(timer); }, []); useEffect(() => { if (page === 'creator') window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); }, [page]);
  useEffect(() => {
    let active = true;
    let removeListener: (() => void) | undefined;
    CapacitorApp.addListener('backButton', () => {
      if (modal) { setModal(null); return; }
      if (page === 'home') { void CapacitorApp.exitApp(); return; }
            if (page === 'form') { setPage(editing ? 'list' : 'choose-service'); return; }
      if (page === 'choose-service') { setPage(chooserFromList ? 'list' : 'months'); return; }
      if (page === 'list') { setPage('months'); return; }
      if (page === 'food' || page === 'brake' || page === 'siemens-cold-double' || page === 'atc-middle-block') { setPage('seer'); return; }
      if (page === 'seer') { setPage('home'); return; }
      setPage('home');
    }).then((listener) => {
      if (active) removeListener = () => { void listener.remove(); };
      else void listener.remove();
    });
    return () => { active = false; removeListener?.(); };
  }, [modal, page, editing, chooserFromList]);
  const updateStore = (change: (current: Store) => Store) => setStore((current) => { const next = change(current); return { ...next, numberingVersion: 5, services: orderAndRecalculate(renumberServicesByMonth(next.services)) }; });
  const selectedMonth = store.months.find((item) => item.id === monthId); const reportMonth = store.months.find((item) => item.id === reportMonthId); const nextServiceNumber = Math.max(0, ...store.services.filter((item) => item.monthId === monthId).map((item) => item.number || 0)) + 1; const todayLabel = useMemo(() => getTodayLabel(), [todayTick]);
  const homeCalendar = useMemo(() => {
    const parts = new Intl.DateTimeFormat('en-US-u-ca-persian', { year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date(todayTick));
    const number = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value || 0);
    const year = number('year'); const month = number('month'); const day = number('day');
    const workMonth = day <= 15 ? (month === 1 ? 12 : month - 1) : month;
    const workYear = day <= 15 && month === 1 ? year - 1 : year;
    const monthName = MONTH_NAMES[workMonth - 1] || todayLabel.month;
    const orderedWorkMonths = sortMonthsNewestFirst(store.months);
    const currentRecord = orderedWorkMonths[0] || null;
    const previousRecord = orderedWorkMonths[1] || null;
    const currentServices = currentRecord ? store.services.filter((item) => item.monthId === currentRecord.id) : [];
    const previousServices = previousRecord ? store.services.filter((item) => item.monthId === previousRecord.id) : [];
    const currentLeaves = currentRecord ? store.leaves.filter((item) => item.monthId === currentRecord.id) : [];
    const previousLeaves = previousRecord ? store.leaves.filter((item) => item.monthId === previousRecord.id) : [];
    const currentStats = getStats(currentServices, currentLeaves);
    const previousStats = getStats(previousServices, previousLeaves);
    // دوره کارکرد از روز ۱۶ هر ماه تا روز ۱۵ ماه بعد است.
    const startMonth = day >= 16 ? month : (month === 1 ? 12 : month - 1);
    const startYear = day >= 16 ? year : (month === 1 ? year - 1 : year);
    const currentPeriodStart = jalaliDayNumber(startYear, startMonth, 16);
    const todayAbsolute = jalaliDayNumber(year, month, day);
    const comparisonElapsedDays = Math.max(1, todayAbsolute - currentPeriodStart + 1);
    const previousStartMonth = startMonth === 1 ? 12 : startMonth - 1;
    const previousStartYear = startMonth === 1 ? startYear - 1 : startYear;
    const previousPeriodStart = jalaliDayNumber(previousStartYear, previousStartMonth, 16);
    const previousPeriodEnd = previousPeriodStart + comparisonElapsedDays - 1;
    const inRange = (value: string, from: number, to: number) => {
      const parsed = parseJalaliDate(value);
      if (!parsed) return false;
      const absolute = jalaliDayNumber(parsed.year, parsed.month, parsed.day);
      return absolute >= from && absolute <= to;
    };
    // مقایسه کارت سوم: فقط روزهای سپری‌شده از دوره جاری با همان تعداد روز از دوره قبل سنجیده می‌شود.
    // مقایسه بر اساس تاریخ واقعی ثبت‌ها انجام می‌شود؛ شناسه ماه فقط برای دسته‌بندی است
    // و نباید باعث صفر شدن آمار در صورت جابه‌جایی/ساخت دیرهنگام دوره شود.
    const comparisonCurrentServices = store.services.filter((item) => inRange(item.startDate, currentPeriodStart, todayAbsolute));
    const comparisonPreviousServices = store.services.filter((item) => inRange(item.startDate, previousPeriodStart, previousPeriodEnd));
    const comparisonCurrentLeaves = store.leaves.filter((item) => inRange(item.date, currentPeriodStart, todayAbsolute));
    const comparisonPreviousLeaves = store.leaves.filter((item) => inRange(item.date, previousPeriodStart, previousPeriodEnd));
    const comparisonCurrentStats = getStats(comparisonCurrentServices, comparisonCurrentLeaves);
    const comparisonPreviousStats = getStats(comparisonPreviousServices, comparisonPreviousLeaves);
    const monthLength = jalaliMonthLength(workYear, workMonth);
    const elapsedDays = day <= 15 ? jalaliMonthLength(month === 1 ? year - 1 : year, month === 1 ? 12 : month - 1) - 15 + day : day - 15;
    const remainingDays = Math.max(0, monthLength - elapsedDays);
    const progress = monthLength ? Math.min(100, Math.round(elapsedDays / monthLength * 100)) : 0;
    return { year: workYear, month: workMonth, day, monthName, currentRecord, previousRecord, currentServices, previousServices, currentStats, previousStats, comparisonCurrentStats, comparisonPreviousStats, comparisonElapsedDays, monthLength, remainingDays, progress };
  }, [store, todayTick, todayLabel.month]);
  useEffect(() => {
    void NativeWidget.updateRemainingDays({
      remainingDays: homeCalendar.remainingDays
    }).catch((error) => console.warn('به‌روزرسانی ویجت سیربوک انجام نشد:', error));
  }, [homeCalendar.remainingDays, todayTick]);
  // Widget 2 always shows the newest created month, independent of the month selected in the app.
  useEffect(() => {
    const newestMonths = sortMonthsNewestFirst(store.months);
    const activeMonth = newestMonths.find((month) => !!month.name?.trim()) || newestMonths[0] || null;
    const monthServices = activeMonth
      ? store.services.filter((service) => service.monthId === activeMonth.id)
      : [];
    const passengerCount = monthServices.filter((service) => service.kind === 'passenger').length;
    const workMinutes = monthServices.reduce((total, service) => total + parseDuration(service.workDuration), 0);
    const latestServiceDate = [...monthServices].sort(compareServices).slice(-1)[0]?.startDate;
    const parsedServiceDate = latestServiceDate ? parseJalaliDate(latestServiceDate) : null;
    const monthName = activeMonth?.name?.trim()
      || (activeMonth?.startMonth
        ? (MONTH_NAMES[activeMonth.startMonth - 1] || '') + ' ' + toFa(activeMonth.startYear || '')
        : '')
      || (parsedServiceDate
        ? (MONTH_NAMES[parsedServiceDate.month - 1] || '') + ' ' + toFa(parsedServiceDate.year)
        : `${homeCalendar.monthName} ${toFa(homeCalendar.year)}`);
    void NativeWidget.updateSummary({
      passengerCount,
      workMinutes,
      monthName: monthName.trim()
    }).catch((error) => console.warn('به‌روزرسانی آمار ویجت دوم سیربوک انجام نشد:', error));
  }, [store.months, store.services, homeCalendar.monthName, homeCalendar.year]);
  const previousPassengerCount = homeCalendar.previousStats.passengerCount; const currentPassengerCount = homeCalendar.currentStats.passengerCount; const trainBoardX = previousPassengerCount === 0 ? 310 : Math.max(54, 310 - previousPassengerCount * 8); const trainFrontX = Math.max(-55, previousPassengerCount > 0 ? 354 + (trainBoardX - 354) * (currentPassengerCount / previousPassengerCount) : 354 - currentPassengerCount * 8);
   const monthServices = useMemo(() => store.services.filter((item) => item.monthId === monthId).sort(compareServices), [store.services, monthId]);
  const filteredServices = useMemo(() => { const numbered = monthServices.map((service, index) => ({ ...service, number: index + 1 })); const query = normalizeSearch(search); const visible = query ? numbered.filter((service) => normalizeSearch([service.colleague, service.startDate, service.endDate, service.startTrain, service.endTrain, service.dutyType].join(' ')).includes(query)) : numbered; return [...visible].sort((a, b) => b.number - a.number || a.id.localeCompare(b.id)); }, [monthServices, search]);
  const reportItems = useMemo(() => store.services.filter((service) => service.monthId === reportMonthId).sort(compareServices), [store.services, reportMonthId]); const reportLeaves = useMemo(() => store.leaves.filter((leave) => leave.monthId === reportMonthId), [store.leaves, reportMonthId]); const rowsForReport = useMemo(() => reportRows(reportItems, reportLeaves), [reportItems, reportLeaves]); const monthLeaves = useMemo(() => store.leaves.filter((leave) => leave.monthId === leaveMonthId).sort((a, b) => { const first = parseJalaliDate(a.date)!; const second = parseJalaliDate(b.date)!; return jalaliDayNumber(first.year, first.month, first.day) - jalaliDayNumber(second.year, second.month, second.day) || a.id.localeCompare(b.id); }), [store.leaves, leaveMonthId]); const selectedPrintColumns = useMemo(() => PRINT_COLUMNS.filter((column) => printColumns.includes(column.key)), [printColumns]);
  const setServiceField = (field: keyof Service, value: string | boolean) => setForm((current) => { const next = { ...current, [field]: value } as Service; if (field === 'startReserved' && value === true) next.startTrain = ''; if (field === 'endReserved' && value === true) next.endTrain = ''; if (['startDate', 'startTime', 'endDate', 'endTime'].includes(field) && !current.manual) next.workDuration = workDuration(next.startDate, next.startTime, next.endDate, next.endTime); return next; });
  const listenForColleague = async () => { try { const result = await NativeSpeechRecognition.listen(); const recognizedText = String(result?.text || '').trim(); if (!recognizedText) { setNotice('گفتاری تشخیص داده نشد؛ دوباره تلاش کنید.', 'warning'); return; } setServiceField('colleague', recognizedText); setNotice('نام همکار با موفقیت تشخیص داده شد.', 'success'); } catch (error) { console.error('تشخیص گفتار فارسی ناموفق بود:', error); setNotice('تشخیص گفتار در این گوشی در دسترس نیست. می‌توانید نام همکار را تایپ کنید.', 'warning'); } };
  const openMonth = (month: Month) => { setMonthId(month.id); setSearch(''); if (monthAction === 'new') { setChooserFromList(false); setPage('choose-service'); } else setPage('list'); };
  const saveMonth = () => { const name = normalizeName(monthName); if (!name) return setNotice('نام ماه کارکرد را وارد کنید.', 'warning'); updateStore((current) => activeMonth ? { ...current, months: current.months.map((item) => item.id === activeMonth.id ? { ...item, name, needsReview: false } : item) } : { ...current, months: [...current.months, { id: makeId(), name, order: current.months.length, createdAt: Date.now() }] }); setModal(null); setActiveMonth(null); setMonthName(''); setNotice(activeMonth ? 'نام ماه کارکرد ویرایش شد.' : 'ماه کارکرد با موفقیت ثبت شد.', 'success'); };
  const saveService = () => { if (!form.colleague.trim()) return setNotice('وارد کردن نام همکار الزامی است.'); if (!form.startDate) return setNotice('انتخاب تاریخ شروع الزامی است.'); if (form.kind === 'duty') { if (!form.dutyType) return setNotice('نوع کشیک را انتخاب کنید.'); if (form.endDate && form.startTime && form.endTime) { const start = absoluteMinutes(form.startDate, form.startTime); const end = absoluteMinutes(form.endDate, form.endTime); if (start === null || end === null) return setNotice('ساعت شروع و پایان کشیک را بررسی کنید.', 'error'); if (end < start) return setNotice('زمان پایان کشیک نمی‌تواند قبل از زمان شروع باشد.', 'error'); } } const normalized = { ...form, foodCount: form.kind === 'duty' ? (form.foodEligible ? 1 : 0) : form.foodCount, colleague: form.colleague.trim(), startTrain: form.kind === 'duty' || form.startReserved ? '' : form.startTrain, endTrain: form.kind === 'duty' || form.endReserved ? '' : form.endTrain, startReserved: form.kind === 'duty' ? false : form.startReserved, endReserved: form.kind === 'duty' ? false : form.endReserved, belowRest: form.kind === 'duty' ? '۰۰:۰۰' : form.belowRest }; updateStore((current) => editing ? { ...current, services: current.services.map((item) => item.id === normalized.id ? normalized : item) } : { ...current, services: [...current.services, normalized] }); setNotice(editing ? (form.kind === 'duty' ? 'کشیک با موفقیت ویرایش شد.' : 'سرویس با موفقیت ویرایش شد.') : (form.kind === 'duty' ? 'کشیک با موفقیت ثبت شد.' : 'سرویس با موفقیت ثبت شد.'), 'success'); setPage('list'); };
  const confirmServiceDelete = () => { if (!serviceToDelete) return; updateStore((current) => ({ ...current, services: current.services.filter((item) => item.id !== serviceToDelete.id) })); setModal(null); setServiceToDelete(null); setNotice('سرویس حذف شد و زیر استراحت‌ها دوباره محاسبه شدند.'); };
  const saveLeave = () => { if (!store.months.some((month) => month.id === leaveMonthId)) return setNotice('ابتدا یک ماه معتبر انتخاب کنید.', 'error'); if (!parseJalaliDate(leaveDate)) return setNotice('تاریخ مرخصی را انتخاب کنید.', 'warning'); if (store.leaves.some((leave) => leave.monthId === leaveMonthId && toEnglishDigits(leave.date) === toEnglishDigits(leaveDate) && leave.id !== editingLeaveId)) return setNotice('برای این تاریخ در این ماه مرخصی ثبت شده است.', 'warning'); const leave: Leave = { id: editingLeaveId || makeId(), monthId: leaveMonthId, date: leaveDate }; updateStore((current) => ({ ...current, leaves: editingLeaveId ? current.leaves.map((item) => item.id === editingLeaveId ? leave : item) : [...current.leaves, leave] })); setEditingLeaveId(null); setLeaveDate(''); setNotice('مرخصی با موفقیت ثبت شد.', 'success'); };
  const outputRows = (items: ReportRow[], offset: number) => items.map((row, index) => selectedPrintColumns.map((column) => reportCellValue(row, column.key, offset + index))); const reportSummaryText = (summary: ReturnType<typeof getStats>) => `تعداد سرویس: ${manualPrintSummary ? toFa(summary.count) : ''}     |     تعداد مرخصی: ${manualPrintSummary ? toFa(summary.leaveCount) : ''}     |     تعداد غذا: ${manualPrintSummary ? toFa(summary.foodCount) : ''}     |     مجموع ساعت کار: ${manualPrintSummary ? summary.work : ''}     |     مجموع زیر استراحت: ${manualPrintSummary ? summary.rest : ''}`; const outputFileName = (extension: 'xlsx' | 'pdf' | 'jpg', pageNumber?: number) => `سیربوک_${safeFilePart(reportMonth?.name || '')}${pageNumber && pageNumber > 1 ? `_${toFa(pageNumber)}` : ''}.${extension}`; const reportMetaValues = () => [`نام و نام خانوادگی: ${reportInfo.fullName || '—'}`, `کد انحصاری: ${toFa(reportInfo.personalCode || '—')}`, `تاریخ از: ${toFa(reportInfo.fromDate || '—')}`, `تا تاریخ: ${toFa(reportInfo.toDate || '—')}`];
  const saveGeneratedFiles = async (files: File[]) => {
    const savedFiles: SavedNativeFile[] = [];
    for (const file of files) {
      const data = await fileToBase64(file);
      const mimeType = file.type || 'application/octet-stream';
      const result = await NativeDownloads.saveFile({ fileName: file.name, mimeType, data });
      if (!result?.saved || !result.uri) throw new Error(`ذخیره فایل «${file.name}» توسط اندروید تأیید نشد.`);
      savedFiles.push({ fileName: file.name, mimeType, uri: result.uri });
    }
    if (!savedFiles.length) throw new Error('هیچ فایلی برای ذخیره وجود ندارد.');
    setSavedFileInfo(savedFiles[savedFiles.length - 1]);
    setNotice('', 'success');
  };
  const saveOutputFile = async (file: File) => {
    try {
      const data = await fileToBase64(file);
      const mimeType = file.type || 'application/octet-stream';
      const result = await NativeDownloads.saveFile({ fileName: file.name, mimeType, data });
      if (!result?.saved || !result.uri) throw new Error('ذخیره‌ساز اندروید ذخیره فایل را تأیید نکرد.');
      setSavedFileInfo({ fileName: file.name, mimeType, uri: result.uri });
      setNotice('', 'success');
    } catch (error) {
      console.error('ذخیره بومی فایل ناموفق بود:', file.name, error);
      setNotice(error instanceof Error ? `ذخیره فایل انجام نشد: ${error.message}` : 'ذخیره فایل در پوشه Download/سیربوک انجام نشد.', 'error');
    }
  };
  const openSavedOutputFile = async () => {
    if (!savedFileInfo) return;
    try { await NativeDownloads.openFile({ uri: savedFileInfo.uri, mimeType: savedFileInfo.mimeType }); }
    catch (error) { console.error('باز کردن فایل ذخیره‌شده ناموفق بود:', error); setNotice('باز کردن فایل ممکن نشد. فایل در پوشه Download/سیربوک باقی مانده است.', 'error'); }
  };
  const closeSavedFileDialog = () => setSavedFileInfo(null);
  const shareOutputFile = async (file: File) => { try { const shareData: ShareData = { files: [file], title: file.name }; if (!navigator.share || (navigator.canShare && !navigator.canShare(shareData))) { setNotice('اشتراک‌گذاری مستقیم در این دستگاه در دسترس نیست؛ ابتدا فایل را ذخیره کنید.', 'warning'); return; } await navigator.share(shareData); } catch (error) { if (error instanceof DOMException && error.name === 'AbortError') return; console.error('اشتراک‌گذاری خروجی ناموفق بود:', file.name, error); setNotice('اشتراک‌گذاری فایل انجام نشد؛ ابتدا فایل را ذخیره کنید.', 'error'); } };
  const createBackup = () => { if (!backupMonthIds.length) return setNotice('حداقل یک ماه را برای پشتیبان‌گیری انتخاب کنید.', 'warning'); const selected = store.months.filter((month) => backupMonthIds.includes(month.id)); const payload: BackupFile = { fileType: BACKUP_FILE_TYPE, formatVersion: BACKUP_FORMAT_VERSION, createdAt: new Date().toISOString(), appVersion: '1.1.0', months: selected.map((month) => ({ month: { ...month }, services: store.services.filter((service) => service.monthId === month.id).map((service) => ({ ...service })), leaves: store.leaves.filter((leave) => leave.monthId === month.id).map((leave) => ({ ...leave })) })) }; const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }); const file = new File([blob], `سیربوک_${backupDatePart()}.json`, { type: blob.type }); saveOutputFile(file); };
  const chooseBackupFile = async (file?: File) => { if (!file) return; try { if (file.size > 10 * 1024 * 1024) throw new Error('حجم فایل پشتیبان بیشتر از حد مجاز است.'); const parsed = parseBackupFile(JSON.parse(await file.text())); setPendingBackup(parsed); setModal('restore-choice'); } catch (error) { console.error('بررسی فایل پشتیبان ناموفق بود:', error); setPendingBackup(null); setNotice(error instanceof Error ? error.message : 'فایل پشتیبان معتبر نیست.', 'error'); } finally { if (backupInputRef.current) backupInputRef.current.value = ''; } };
  const restoreBackup = (mode: RestoreMode) => { if (!pendingBackup) return; try { let importedMonths = 0; let importedServices = 0; let skippedMonths = 0; let skippedServices = 0; updateStore((current) => { const months = current.months.map((month) => ({ ...month })); let services = current.services.map((service) => ({ ...service })); let leaves = current.leaves.map((leave) => ({ ...leave })); const usedLeaveIds = new Set(leaves.map((leave) => leave.id)); const usedMonthIds = new Set(months.map((month) => month.id)); const usedServiceIds = new Set(services.map((service) => service.id)); pendingBackup.months.forEach(({ month: sourceMonth, services: sourceServices, leaves: sourceLeaves = [] }) => { const existing = months.find((month) => month.id === sourceMonth.id || normalizeName(month.name) === normalizeName(sourceMonth.name)); if (existing && mode === 'skip') { skippedMonths += 1; skippedServices += sourceServices.length; return; } let targetMonth: Month; if (existing) { targetMonth = existing; if (mode === 'replace') { Object.assign(targetMonth, { ...sourceMonth, id: existing.id, order: existing.order }); services = services.filter((service) => service.monthId !== existing.id); leaves = leaves.filter((leave) => leave.monthId !== existing.id); } } else { const id = usedMonthIds.has(sourceMonth.id) ? makeId() : sourceMonth.id; targetMonth = { ...sourceMonth, id, order: months.length }; months.push(targetMonth); usedMonthIds.add(id); importedMonths += 1; } const existingForMonth = services.filter((service) => service.monthId === targetMonth.id); const signatures = new Set(existingForMonth.map(serviceSignature)); sourceServices.forEach((sourceService) => { const duplicate = mode === 'merge' && (existingForMonth.some((service) => service.id === sourceService.id) || signatures.has(serviceSignature(sourceService))); if (duplicate) { skippedServices += 1; return; } const id = usedServiceIds.has(sourceService.id) ? makeId() : sourceService.id; const restored = { ...sourceService, kind: sourceService.kind === 'duty' ? 'duty' as const : 'passenger' as const, dutyType: sourceService.dutyType === 'دپو' || sourceService.dutyType === 'مانور' ? sourceService.dutyType : '', id, monthId: targetMonth.id, startReserved: sourceService.startReserved === true, endReserved: sourceService.endReserved === true }; services.push(restored); usedServiceIds.add(id); signatures.add(serviceSignature(restored)); importedServices += 1; }); sourceLeaves.forEach((sourceLeave) => { if (leaves.some((leave) => leave.monthId === targetMonth.id && toEnglishDigits(leave.date) === toEnglishDigits(sourceLeave.date))) return; const id = usedLeaveIds.has(sourceLeave.id) ? makeId() : sourceLeave.id; leaves.push({ ...sourceLeave, id, monthId: targetMonth.id }); usedLeaveIds.add(id); }); if (existing && mode === 'replace') importedMonths += 1; }); return { months, services, leaves, numberingVersion: 3 }; }); setModal(null); setPendingBackup(null); const skipped = skippedMonths || skippedServices ? ` ${toFa(skippedMonths)} ماه و ${toFa(skippedServices)} سرویس تکراری وارد نشد.` : ''; setNotice('فایل پشتیبان با موفقیت فراخوانی شد.', 'success'); } catch (error) { console.error('فراخوانی پشتیبان ناموفق بود:', error); setNotice('فراخوانی اطلاعات انجام نشد و اطلاعات فعلی بدون تغییر باقی ماند.', 'error'); } };
  const prepareOutput = async (label: string, kind: OutputKind, builder: () => Promise<File[]>) => { if (outputBusy) return; if (!reportMonth || !safeFilePart(reportMonth.name)) return setNotice('ابتدا ماه کارکرد معتبر را انتخاب کنید.', 'warning'); if (!rowsForReport.length) return setNotice('برای این ماه سرویس یا مرخصی برای گزارش وجود ندارد.'); const historyKey = `${reportMonth.id}:${kind}`; const history = readOutputHistory(); setOutputBusy(true); setNotice('فایل در حال آماده‌سازی است.', 'info'); try { const files = await builder(); if (!files.length) throw new Error('خروجی خالی است.'); await saveGeneratedFiles(files); if (!history.includes(historyKey)) { try { localStorage.setItem(OUTPUT_HISTORY_KEY, JSON.stringify([...history, historyKey])); } catch (error) { console.warn('ثبت تاریخچه نام خروجی ممکن نشد:', error); } } } catch (error) { console.error('ساخت یا ذخیره خروجی ناموفق بود:', label, error); setNotice('ساخت یا ذخیره فایل انجام نشد. دوباره تلاش کنید.', 'error'); } finally { setOutputBusy(false); } };
  const startSelectedOutput = () => { if (!outputKind) return setNotice('نوع خروجی را انتخاب کنید.'); if (!reportMonthId) return setNotice('ماه کارکرد را انتخاب کنید.'); if (!selectedPrintColumns.length) return setNotice('حداقل یک ستون را برای گزارش انتخاب کنید.', 'warning'); const configurations: Record<OutputKind, { label: string; build: () => Promise<File[]> }> = { excel: { label: 'گزارش اکسل', build: buildExcel }, pdf: { label: 'گزارش پی‌دی‌اف', build: buildPdf }, jpg: { label: 'تصویر گزارش', build: buildImages } }; const selected = configurations[outputKind]; void prepareOutput(selected.label, outputKind, selected.build); };
  const setCenteredRange = (XLSX: typeof import('xlsx'), sheet: WorkSheet, start: number, end: number, row: number, fontSize = 12, bold = false) => { for (let column = start; column <= end; column += 1) { const address = XLSX.utils.encode_cell({ r: row, c: column }); if (!sheet[address]) sheet[address] = { t: 's', v: '' }; sheet[address].s = { alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 }, font: { name: 'Vazirmatn', sz: fontSize, bold, color: { rgb: '000000' } }, fill: { fgColor: { rgb: 'FFFFFF' } }, border: { top: { style: 'thin', color: { rgb: '000000' } }, bottom: { style: 'thin', color: { rgb: '000000' } }, left: { style: 'thin', color: { rgb: '000000' } }, right: { style: 'thin', color: { rgb: '000000' } } } }; } };
  const buildExcel = async (): Promise<File[]> => { const XLSX = await import('xlsx'); const pages = splitReportPages(rowsForReport); const columnCount = selectedPrintColumns.length; if (!columnCount) throw new Error('ستونی برای گزارش انتخاب نشده است.'); const totalColumnWeight = selectedPrintColumns.reduce((sum, column) => sum + column.width, 0); const rows: unknown[][] = []; const rowHeights: Array<{ hpt: number }> = []; const pageBreakRows: number[] = []; const sections: Array<{ titleRow: number; infoRow: number; headerRow: number; firstServiceRow: number; lastServiceRow: number; spacerRow: number | null; summaryRow: number }> = []; const serviceAreaHeight = 450; pages.forEach((items, pageIndex) => { if (pageIndex > 0) pageBreakRows.push(rows.length); const titleRow = rows.length; rows.push(['مشخصات گزارش کارکرد']); rowHeights.push({ hpt: 22 }); const infoRow = rows.length; rows.push([reportMetaValues().join('     |     ')]); rowHeights.push({ hpt: 28 }); const headerRow = rows.length; rows.push(selectedPrintColumns.map((column) => column.label)); rowHeights.push({ hpt: 24 }); const serviceRowHeight = Math.min(36, serviceAreaHeight / Math.max(items.length, 1)); const firstServiceRow = rows.length; outputRows(items, pageIndex * SERVICES_PER_REPORT_PAGE).forEach((row) => { rows.push(row); rowHeights.push({ hpt: serviceRowHeight }); }); const lastServiceRow = rows.length - 1; const usedServiceHeight = serviceRowHeight * items.length; let spacerRow: number | null = null; if (usedServiceHeight < serviceAreaHeight) { spacerRow = rows.length; rows.push(Array(columnCount).fill('')); rowHeights.push({ hpt: serviceAreaHeight - usedServiceHeight }); } const summaryRow = rows.length; rows.push([reportSummaryText(getStats(reportItems, reportLeaves))]); rowHeights.push({ hpt: 34 }); sections.push({ titleRow, infoRow, headerRow, firstServiceRow, lastServiceRow, spacerRow, summaryRow }); }); const sheet = XLSX.utils.aoa_to_sheet(rows); sheet['!views'] = [{ rightToLeft: true }]; sheet['!cols'] = selectedPrintColumns.map((column) => ({ wch: Math.max(8, Math.round((column.width / totalColumnWeight) * 120)) })); sheet['!rows'] = rowHeights; sheet['!pageSetup'] = { orientation: 'landscape', paperSize: 9, fitToWidth: 1, fitToHeight: 0, horizontalDpi: 300, verticalDpi: 300, blackAndWhite: true }; sheet['!margins'] = { left: EXCEL_MARGIN_INCH, right: EXCEL_MARGIN_INCH, top: EXCEL_MARGIN_INCH, bottom: EXCEL_MARGIN_INCH, header: 0, footer: 0 }; sheet['!rowBreaks'] = pageBreakRows.map((row) => ({ id: row })); sections.forEach(({ titleRow, infoRow, headerRow, firstServiceRow, lastServiceRow, spacerRow, summaryRow }) => { sheet['!merges'] = [...(sheet['!merges'] || []), { s: { r: titleRow, c: 0 }, e: { r: titleRow, c: columnCount - 1 } }, { s: { r: infoRow, c: 0 }, e: { r: infoRow, c: columnCount - 1 } }, { s: { r: summaryRow, c: 0 }, e: { r: summaryRow, c: columnCount - 1 } }]; setCenteredRange(XLSX, sheet, 0, columnCount - 1, titleRow, 12, true); setCenteredRange(XLSX, sheet, 0, columnCount - 1, infoRow, 12); setCenteredRange(XLSX, sheet, 0, columnCount - 1, headerRow, 12, true); for (let row = firstServiceRow; row <= lastServiceRow; row += 1) setCenteredRange(XLSX, sheet, 0, columnCount - 1, row, 12); if (spacerRow !== null) setCenteredRange(XLSX, sheet, 0, columnCount - 1, spacerRow, 12); setCenteredRange(XLSX, sheet, 0, columnCount - 1, summaryRow, 15, true); }); sheet['!printArea'] = `A1:${XLSX.utils.encode_col(columnCount - 1)}${rows.length}`; const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, 'لیست کارکرد'); const bytes = XLSX.write(book, { bookType: 'xlsx', type: 'array', compression: true }); return [new File([bytes], outputFileName('xlsx'), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })]; };
  const buildImages = async (): Promise<File[]> => { await document.fonts.ready; const groups = splitReportPages(rowsForReport); const files: File[] = []; const meta = reportMetaValues(); const totalWeight = selectedPrintColumns.reduce((sum, column) => sum + column.width, 0); if (!totalWeight) throw new Error('ستونی برای گزارش انتخاب نشده است.'); const canvasWidth = 2480; const canvasHeight = 1754; const outputScale = 3508 / canvasWidth; const pxPerMm = canvasWidth / A4_LANDSCAPE_WIDTH_MM; const sideMargin = Math.round(REPORT_MARGIN_MM * pxPerMm); const pageMargin = sideMargin; const tableWidth = canvasWidth - sideMargin * 2; const tableFontSize = 35; const specificationHeight = 145; const workTop = pageMargin + specificationHeight; const tableHeaderHeight = 68; const summaryHeight = 100; const summaryTop = canvasHeight - pageMargin - summaryHeight; const serviceAreaHeight = summaryTop - workTop - tableHeaderHeight; for (let pageIndex = 0; pageIndex < groups.length; pageIndex += 1) { const pageItems = groups[pageIndex]; const canvas = document.createElement('canvas'); canvas.width = Math.round(canvasWidth * outputScale); canvas.height = Math.round(canvasHeight * outputScale); const context = canvas.getContext('2d'); if (!context) continue; context.scale(outputScale, outputScale); const headerLabels = selectedPrintColumns.map((column) => column.key === 'serviceNumber' ? 'شماره' : column.label); const headerFontSize = 29; context.font = `bold ${headerFontSize}px Vazirmatn, sans-serif`; const minimumHeaderWidths = headerLabels.map((label) => Math.ceil(context.measureText(label).width) + 20); const minimumHeaderWidthTotal = minimumHeaderWidths.reduce((sum, width) => sum + width, 0); const remainingTableWidth = Math.max(0, tableWidth - minimumHeaderWidthTotal); const widths = minimumHeaderWidthTotal <= tableWidth ? selectedPrintColumns.map((column, index) => minimumHeaderWidths[index] + remainingTableWidth * column.width / totalWeight) : minimumHeaderWidths.map((width) => tableWidth * width / minimumHeaderWidthTotal); const fitCompleteTextFont = (text: string, font: string, maxWidth: number) => { const sizeMatch = font.match(/(\d+(?:\.\d+)?)px/); if (!sizeMatch) return font; const initialSize = Number(sizeMatch[1]); let fittedSize = initialSize; context.font = font; while (fittedSize > 14 && context.measureText(text).width > maxWidth) { fittedSize -= 1; context.font = font.replace(sizeMatch[0], `${fittedSize}px`); } return context.font; }; const centerText = (text: string, x: number, y: number, font: string, maxWidth: number) => { context.direction = 'rtl'; context.textAlign = 'center'; context.textBaseline = 'middle'; context.font = fitCompleteTextFont(text, font, maxWidth); context.fillStyle = '#000000'; context.fillText(text, x, y, Math.max(1, maxWidth)); }; const centerHeaderText = (text: string, x: number, y: number, maxWidth: number) => { context.direction = 'rtl'; context.textAlign = 'center'; context.textBaseline = 'middle'; context.fillStyle = '#ffffff'; context.font = `bold ${headerFontSize}px Vazirmatn, sans-serif`; context.fillText(text, x, y, Math.max(16, maxWidth - 12)); }; const outlinedBox = (x: number, y: number, width: number, height: number, lineWidth = 2) => { context.fillStyle = '#ffffff'; context.fillRect(x, y, width, height); context.strokeStyle = '#000000'; context.lineWidth = lineWidth; context.strokeRect(x, y, width, height); }; context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height); outlinedBox(sideMargin, pageMargin, tableWidth, specificationHeight, 2);
    // نشان سیربوک در سمت چپ عنوان؛ اندازه کادر اصلی و جای عنوان ثابت می‌ماند.
    const brandBadgeWidth = Math.round(13 * pxPerMm);
    const brandBadgeHeight = Math.round(3.5 * pxPerMm);
    const brandBadgeX = sideMargin + 10;
    const brandBadgeY = pageMargin - 1;
    context.fillStyle = '#000000';
    context.beginPath();
    context.moveTo(brandBadgeX, brandBadgeY);
    context.lineTo(brandBadgeX + brandBadgeWidth, brandBadgeY);
    context.lineTo(brandBadgeX + brandBadgeWidth, brandBadgeY + brandBadgeHeight - 9);
    context.quadraticCurveTo(brandBadgeX + brandBadgeWidth, brandBadgeY + brandBadgeHeight, brandBadgeX + brandBadgeWidth - 9, brandBadgeY + brandBadgeHeight);
    context.lineTo(brandBadgeX + 9, brandBadgeY + brandBadgeHeight);
    context.quadraticCurveTo(brandBadgeX, brandBadgeY + brandBadgeHeight, brandBadgeX, brandBadgeY + brandBadgeHeight - 9);
    context.closePath();
    context.fill();
    context.save();
    context.direction = 'rtl';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#ffffff';
    context.font = 'bold 20px Vazirmatn, sans-serif';
    context.fillText('سیربوک  V:1.0', brandBadgeX + brandBadgeWidth / 2, brandBadgeY + brandBadgeHeight / 2, brandBadgeWidth - 12);
    context.restore();
    centerText('لیست کارکرد', canvasWidth / 2, pageMargin + 35, 'bold 35px Vazirmatn, sans-serif', tableWidth - 24);
    const infoTop = pageMargin + 65; const infoHeight = specificationHeight - 65; const infoWidth = tableWidth / meta.length; meta.forEach((value, index) => { const right = canvasWidth - sideMargin - index * infoWidth; outlinedBox(right - infoWidth, infoTop, infoWidth, infoHeight, 1.5); centerText(value, right - infoWidth / 2, infoTop + infoHeight / 2, '35px Vazirmatn, sans-serif', infoWidth - 18); }); context.strokeStyle = '#000000'; context.lineWidth = 4; context.beginPath(); context.moveTo(sideMargin, workTop); context.lineTo(canvasWidth - sideMargin, workTop); context.stroke(); let right = canvasWidth - sideMargin; selectedPrintColumns.forEach((column, index) => { context.fillStyle = '#4b5563'; context.fillRect(right - widths[index], workTop, widths[index], tableHeaderHeight); context.strokeStyle = '#000000'; context.lineWidth = 2; context.strokeRect(right - widths[index], workTop, widths[index], tableHeaderHeight); const headerLabel = column.key === 'serviceNumber' ? 'شماره' : column.label; centerHeaderText(headerLabel, right - widths[index] / 2, workTop + tableHeaderHeight / 2, widths[index]); right -= widths[index]; }); const rowHeight = Math.min(90, serviceAreaHeight / Math.max(pageItems.length, 1)); const imageRows = pageItems.map((row, rowIndex) => selectedPrintColumns.map((column) => column.key === 'date' ? printMonthDay(row.date) : reportCellValue(row, column.key, pageIndex * SERVICES_PER_REPORT_PAGE + rowIndex))); imageRows.forEach((row, rowIndex) => { right = canvasWidth - sideMargin; const y = workTop + tableHeaderHeight + rowIndex * rowHeight; row.forEach((value, columnIndex) => { outlinedBox(right - widths[columnIndex], y, widths[columnIndex], rowHeight, 1.25); if (value) centerText(value, right - widths[columnIndex] / 2, y + rowHeight / 2, `${tableFontSize}px Vazirmatn, sans-serif`, widths[columnIndex] - 14); right -= widths[columnIndex]; }); }); context.strokeStyle = '#000000'; context.lineWidth = 2; context.strokeRect(sideMargin, workTop, tableWidth, summaryTop - workTop); outlinedBox(sideMargin, summaryTop, tableWidth, summaryHeight, 2.5); const summary = getStats(reportItems, reportLeaves); const summaryItems = [{ title: 'تعداد مسافری: ', amount: toFa(summary.passengerCount) }, { title: 'تعداد کشیک: ', amount: toFa(summary.dutyCount) }, { title: 'تعداد مرخصی: ', amount: toFa(summary.leaveCount) }, { title: 'تعداد غذا: ', amount: toFa(summary.foodCount) }, { title: 'جمع ساعات کار: ', amount: summary.work }, { title: 'جمع زیر استراحت: ', amount: summary.rest }]; const summaryFont = 'bold 44px Vazirmatn, sans-serif'; context.font = summaryFont; const amountWidth = context.measureText('۰۰۰۰۰۰۰۰۰').width; const summaryGap = 28; const summaryItemWidth = (tableWidth - summaryGap * (summaryItems.length - 1)) / summaryItems.length; const countSummaryTitleWidth = summaryItemWidth - amountWidth - 12; const countSummaryFontSize = Math.min(...summaryItems.slice(0, 4).map(({ title }) => { context.font = fitCompleteTextFont(title, summaryFont, countSummaryTitleWidth); return Number(context.font.match(/(\d+(?:\.\d+)?)px/)?.[1] || 44); })); const countSummaryFont = summaryFont.replace('44px', `${countSummaryFontSize}px`); summaryItems.forEach(({ title, amount }, index) => { const itemRight = canvasWidth - sideMargin - index * (summaryItemWidth + summaryGap); const titleWidth = summaryItemWidth - amountWidth - 12; const middleY = summaryTop + summaryHeight / 2; const itemFont = index < 4 ? countSummaryFont : summaryFont; context.font = fitCompleteTextFont(title, itemFont, titleWidth); const renderedTitleWidth = Math.min(context.measureText(title).width, titleWidth); centerText(title, itemRight - titleWidth / 2, middleY, itemFont, titleWidth); if (manualPrintSummary) { context.direction = 'rtl'; context.textAlign = 'right'; context.textBaseline = 'middle'; context.font = summaryFont; context.fillStyle = '#000000'; context.fillText(amount, itemRight - titleWidth / 2 - renderedTitleWidth / 2, middleY, amountWidth); } }); const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 1)); if (blob) files.push(new File([blob], outputFileName('jpg', pageIndex + 1), { type: 'image/jpeg' })); } return files; };
  const buildPdf = async (): Promise<File[]> => { const { jsPDF } = await import('jspdf'); const images = await buildImages(); if (!images.length) throw new Error('تصویر گزارش ساخته نشد.'); const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true }); for (let index = 0; index < images.length; index += 1) { if (index) pdf.addPage('a4', 'landscape'); const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(images[index]); }); pdf.addImage(dataUrl, 'JPEG', 0, 0, A4_LANDSCAPE_WIDTH_MM, A4_LANDSCAPE_HEIGHT_MM, undefined, 'FAST'); } return [new File([pdf.output('arraybuffer')], outputFileName('pdf'), { type: 'application/pdf' })]; };
  const chooseDate = (value: string) => { setServiceField(dateTarget, value); setModal(null); focusNextServiceField(dateTarget === 'startDate' ? (form.kind === 'duty' ? 'duty-start-date' : 'start-date') : (form.kind === 'duty' ? 'duty-end-date' : 'end-date')); }; const chooseReportDate = (value: string) => { setReportInfo((current) => ({ ...current, [reportDateTarget]: value })); setModal(null); };
  const outputOptions: Array<{ kind: OutputKind; label: string; icon: React.ReactNode; testId: string }> = [{ kind: 'excel', label: 'فایل اکسل', icon: <FileSpreadsheet className="h-5 w-5 text-lime-500" />, testId: 'excel' }, { kind: 'pdf', label: 'فایل پی‌دی‌اف', icon: <FileText className="h-5 w-5 text-red-600" />, testId: 'pdf' }, { kind: 'jpg', label: 'تصویر گزارش', icon: <FileImage className="h-5 w-5 text-blue-600" />, testId: 'jpg' }];
  return <main dir="rtl" className="responsive-app min-h-screen overflow-x-hidden bg-[#f3f7fc] text-slate-800"><style>{`
@keyframes warningSwing { 0%, 100% { transform: rotate(-13deg); } 50% { transform: rotate(13deg); } }
.responsive-app { width: 100%; min-width: 0; }
.responsive-app > div { min-width: 0; }
.responsive-app .grid, .responsive-app .flex { min-width: 0; }
.responsive-app .grid > *, .responsive-app .flex > * { min-width: 0; }
.responsive-app p, .responsive-app h1, .responsive-app h2, .responsive-app h3, .responsive-app label, .responsive-app button { overflow-wrap: anywhere; }
.responsive-app input, .responsive-app select, .responsive-app textarea { min-width: 0; max-width: 100%; }
.responsive-app .text-xs { font-size: clamp(0.68rem, calc(0.64rem + 0.18vw), 0.75rem); }
.responsive-app .text-sm { font-size: clamp(0.78rem, calc(0.72rem + 0.24vw), 0.875rem); }
.responsive-app .text-base { font-size: clamp(0.9rem, calc(0.84rem + 0.28vw), 1rem); }
.responsive-app .text-lg { font-size: clamp(1rem, calc(0.94rem + 0.3vw), 1.125rem); }
.responsive-app .text-xl { font-size: clamp(1.12rem, calc(1.02rem + 0.4vw), 1.25rem); }
.responsive-app .text-3xl { font-size: clamp(1.55rem, calc(1.35rem + 1vw), 1.875rem); }
.responsive-app [class~="text-[10px]"] { font-size: clamp(0.58rem, calc(0.55rem + 0.12vw), 0.625rem); }
.responsive-app [class~="text-[11px]"] { font-size: clamp(0.64rem, calc(0.61rem + 0.12vw), 0.6875rem); }
.responsive-app [class~="text-[12px]"] { font-size: clamp(0.7rem, calc(0.66rem + 0.16vw), 0.75rem); }
.responsive-app [class~="text-[13px]"] { font-size: clamp(0.76rem, calc(0.72rem + 0.16vw), 0.8125rem); }
.responsive-app [class~="text-[16px]"] { font-size: clamp(0.9rem, calc(0.84rem + 0.28vw), 1rem); }
.responsive-app [class~="text-[17px]"] { font-size: clamp(0.96rem, calc(0.9rem + 0.28vw), 1.0625rem); }
.responsive-app [class~="text-[20px]"] { font-size: clamp(1.08rem, calc(1rem + 0.42vw), 1.25rem); }
.responsive-app [class~="text-[29px]"] { font-size: clamp(1.45rem, calc(1.2rem + 1.4vw), 1.8125rem); }
.responsive-app [class~="text-[44px]"] { font-size: clamp(2rem, calc(1.5rem + 4vw), 2.75rem); }
@media (max-width: 360px) {
  .responsive-app > div { padding-left: 0.75rem; padding-right: 0.75rem; }
  .responsive-app .home-shell { padding-left: 0; padding-right: 0; }
}
`}</style><div className="mx-auto w-full max-w-3xl px-4 pb-28 pt-5 sm:px-6 lg:px-8">
    {page === 'home' && <section className="home-shell mx-auto w-full max-w-[390px] space-y-3 px-1 pb-5 text-[#12296b]">
      <header className="flex items-center justify-between gap-3 px-1 pt-1">
        <div className="flex min-w-0 items-center gap-2"><BrandLogo src={remoteHomeLogoSrc} onError={() => setRemoteHomeLogoSrc(null)} softReveal /><div className="min-w-0 text-right"><h1 data-testid="home-title" className="text-[29px] font-[950] leading-tight tracking-tight text-[#12296b]">سیربوک</h1><p className="text-[11px] leading-tight text-[#5b6788]">دفتر همراه سیر لکوموتیوران</p></div></div>
        <div className="shrink-0 rounded-[18px] bg-white px-3 py-2 text-right shadow-[0_4px_14px_rgba(18,41,107,.08)]"><p data-testid="home-greeting" className="text-sm font-bold">{savedName.trim() ? savedName.trim().split(/\s+/)[0] + ' جان، سلام' : 'جان، سلام'}</p><p className="mt-0.5 text-xs text-[#5b6788]">تلاشت پربرکت 🌱</p></div>
      </header>
      <div data-testid="home-card-stack" className="relative h-[174px] touch-pan-y select-none" onPointerDown={(event) => { homeTouchStart.current = event.clientX; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerUp={(event) => { if (homeTouchStart.current !== null) { const delta = event.clientX - homeTouchStart.current; if (Math.abs(delta) > 32) setHomeCardIndex((current) => (current + (delta > 0 ? 1 : 2)) % 3); } homeTouchStart.current = null; }} onPointerCancel={() => { homeTouchStart.current = null; }}>
        <div data-testid="home-card-1" className="absolute inset-x-0 top-0 flex h-[170px] flex-col rounded-[22px] border-2 border-[#12296b] bg-white p-3 shadow-[0_0_0_1px_rgba(18,41,107,.10),0_0_14px_rgba(18,41,107,.24),0_6px_18px_rgba(18,41,107,.10)] transition-opacity duration-300 ease-in-out will-change-[opacity]" style={{ opacity: homeCardIndex === 0 ? 1 : 0, zIndex: homeCardIndex === 0 ? 10 : 0, pointerEvents: homeCardIndex === 0 ? 'auto' : 'none' }}>
          <div className="flex h-full items-center justify-between gap-2">
            <div className="flex min-w-0 flex-col items-start gap-3">
              <p className="text-[16px] font-bold text-[#12296b]">امروز {todayLabel.weekday}</p>
              <div className="inline-flex items-center gap-2 rounded-full bg-[#fdf3d9] px-3 py-2 text-[12px] font-semibold text-[#6b4e08]">
                <span className="h-2 w-2 shrink-0 rounded-full bg-[#e0a92e]" />
                <span>{toFa(homeCalendar.remainingDays)} روز تا پایان کارکرد</span>
              </div>
            </div>
            <div className="ml-6 flex shrink-0 items-center gap-2 text-[#12296b]">
              <CalendarDays className="h-[26px] w-[26px] text-[#b8861a] stroke-[1.6]" />
              <div className="flex flex-col items-center leading-none">
                <span className="text-[44px] font-black">{todayLabel.day}</span>
                <span className="mt-1 text-[20px] font-semibold">{todayLabel.month}</span>
              </div>
            </div>
          </div>
        </div>
        <div data-testid="home-card-2" className="absolute inset-x-0 top-0 flex h-[170px] flex-col rounded-[22px] border-2 border-transparent bg-white p-3 shadow-[0_0_0_1px_rgba(18,41,107,.10),0_0_14px_rgba(18,41,107,.24),0_6px_18px_rgba(18,41,107,.10)] transition-opacity duration-300 ease-in-out will-change-[opacity]" style={{ opacity: homeCardIndex === 1 ? 1 : 0, zIndex: homeCardIndex === 1 ? 10 : 0, pointerEvents: homeCardIndex === 1 ? 'auto' : 'none' }}>
           <div aria-hidden="true" className="pointer-events-none absolute -inset-[2px] z-20 rounded-[22px] border-2 border-[#12296b]" />
           <div className="flex items-center justify-between gap-2"><p className="text-[13px] font-black">سرویس‌های مسافری</p><div className="rounded-lg bg-[#edf2fa] px-3 py-1.5 text-center"><span className="block text-[10px] text-[#7b87a4]">ماه جاری</span><b className="mt-0.5 block text-base font-black">{toFa(currentPassengerCount)}</b></div></div>
           <div className="-mx-[14px] relative mt-0.5 flex min-h-0 flex-1 w-[calc(100%+28px)]">
            <svg aria-hidden="true" viewBox="0 0 500 112" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
             <line x1="0" y1="88" x2="500" y2="88" stroke="#8292b2" strokeWidth="2.5"/><line x1="0" y1="96" x2="500" y2="96" stroke="#cbd4e5" strokeWidth="5"/>{Array.from({length:25},(_,i)=><line key={i} x1={i*20+3} y1="91" x2={i*20+3} y2="101" stroke="#9aa8c2" strokeWidth="2"/>)}
            </svg>
            <svg viewBox="0 0 354 112" width="100%" role="img" aria-label="قطار مسافری روی ریل و تابلو تعداد سرویس" className="relative z-[1] block h-full w-full">
             <line x1={trainBoardX} y1="36" x2={trainBoardX} y2="78" stroke="#64748b" strokeWidth="4"/><path d={`M${trainBoardX-36} 2 h72 q5 0 5 5 v39 q0 5 -5 5 h-72 q-5 0 -5 -5 v-39 q0 -5 5 -5`} fill="#12296b" stroke="#d6a83e" strokeWidth="2.5"/><circle cx={trainBoardX-29} cy="11" r="2.5" fill="#f3c75e"/><circle cx={trainBoardX+29} cy="11" r="2.5" fill="#f3c75e"/><text x={trainBoardX} y="24" textAnchor="middle" fontSize="8" fontWeight="700" fill="#ffffff">ماه قبل</text><text x={trainBoardX} y="40" textAnchor="middle" fontSize="17" fontWeight="900" fill="#f3c75e">{toFa(previousPassengerCount)}</text><path d={`M${trainBoardX-6} 78 h12 l-6 6 z`} fill="#64748b"/>
             <g data-testid="animated-chart-train" style={{ transform: `translateX(${trainFrontX}px)`, transition: 'transform 1.35s cubic-bezier(.22,.75,.25,1)', transformOrigin: '0 0' }}>
              <g transform="translate(0 52) scale(.18)" strokeLinejoin="round">
                <defs>
                  <linearGradient id="seerTrainYellow" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#fff09a"/><stop offset="45%" stopColor="#ffd02c"/><stop offset="100%" stopColor="#e6a000"/></linearGradient>
                  <linearGradient id="seerTrainGlass" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#315d78"/><stop offset="100%" stopColor="#102c42"/></linearGradient>
                </defs>
                <g stroke="#b57b08" strokeWidth="2.5">
                  <path d="M-8 180 L12 170 Q48 145 87 127 Q120 109 157 109 H285 Q310 109 321 124 V197 H-8Z" fill="url(#seerTrainYellow)"/>
                  <path d="M12 168 Q66 125 116 115 Q140 109 170 109 H286 Q307 110 316 126" fill="none" stroke="#fff1a7" strokeWidth="5" strokeLinecap="round"/>
                  <path d="M43 151 Q82 123 120 117 Q140 113 157 113 V151Z" fill="url(#seerTrainGlass)" stroke="#f8f2d6" strokeWidth="3"/>
                  <path d="M80 132 Q98 122 119 117 M80 132 L91 157 M119 117 L126 153" fill="none" stroke="#a8c0ce" strokeWidth="2.5"/>
                  <path d="M170 114 H279 Q296 114 301 130 V152 H170Z" fill="url(#seerTrainGlass)" stroke="#f8f2d6" strokeWidth="3"/>
                  <path d="M207 114 V152 M244 114 V152 M280 116 V152" fill="none" stroke="#a8c0ce" strokeWidth="2.5"/>
                  <path d="M10 170 L32 161 L30 168 L12 177Z" fill="#fff" stroke="#e8aa12" strokeWidth="1.5"/>
                  <path d="M25 177 L43 169" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round"/>
                  <path d="M24 175 Q150 157 321 164" fill="none" stroke="#fff2b7" strokeWidth="4"/>
                </g>
                <path d="M-8 180 H1161 V199 H-8Z" fill="#202830"/>
                <path d="M-8 180 H1161" fill="none" stroke="#525d66" strokeWidth="2"/>
                <g fill="#26323b" stroke="#aebbc3" strokeWidth="3"><circle cx="70" cy="197" r="11"/><circle cx="268" cy="197" r="11"/></g>
                <g transform="translate(321 0)">
                  {Array.from({length:5},(_,i)=><g key={i} transform={`translate(${i*168} 0)`}>
                    <path d="M0 128 Q0 115 14 115 H154 Q168 115 168 128 V180 H0Z" fill="url(#seerTrainYellow)" stroke="#b57b08" strokeWidth="2.5"/>
                    <path d="M12 123 H156 V154 H12Z" fill="url(#seerTrainGlass)" stroke="#f6f1dc" strokeWidth="3"/>
                    <path d="M41 124 V153 M70 124 V153 M99 124 V153 M128 124 V153" fill="none" stroke="#a8c0ce" strokeWidth="2.5"/>
                    <path d="M0 172 H168" fill="none" stroke="#fff1ae" strokeWidth="4"/>
                    <g fill="#28343d" stroke="#aebbc3" strokeWidth="3"><circle cx="37" cy="197" r="10.5"/><circle cx="137" cy="197" r="10.5"/></g>
                  </g>)}
                </g>
              </g>
            </g>
          </svg>
          </div>
        </div>
        <div data-testid="home-card-3" className="absolute inset-x-0 top-0 flex h-[170px] flex-col rounded-[22px] border-2 border-transparent bg-white p-3 shadow-[0_0_0_1px_rgba(18,41,107,.10),0_0_14px_rgba(18,41,107,.24),0_6px_18px_rgba(18,41,107,.10)] transition-opacity duration-300 ease-in-out will-change-[opacity]" style={{ opacity: homeCardIndex === 2 ? 1 : 0, zIndex: homeCardIndex === 2 ? 10 : 0, pointerEvents: homeCardIndex === 2 ? 'auto' : 'none' }}>
          <div aria-hidden="true" className="pointer-events-none absolute -inset-[2px] z-20 rounded-[22px] border-2 border-[#12296b]" />
          <div className="flex items-center justify-start gap-2">
            <p className="text-[13px] font-black text-[#12296b]">مقایسه دوره جاری با بازه مشابه دوره قبل</p>
            <span className="rounded-lg bg-[#fdf3d9] px-2 py-1 text-[10px] font-bold text-[#8a6410]">روز {toFa(homeCalendar.comparisonElapsedDays)} دوره</span>
          </div>
          <div className="mt-1 grid grid-cols-[minmax(0,1fr)_68px_68px] items-center gap-1 border-b border-[#e7ebf3] pb-1 text-center text-[10px] font-bold">
            <span className="text-right text-[#7b87a4]">شاخص</span>
            <span className="text-[#12296b]">این دوره</span>
            <span className="text-[#c18e20]">بازه مشابه قبل</span>
          </div>
          <div className="flex min-h-0 flex-1 flex-col justify-around">
            {[
              ['مسافری', toFa(homeCalendar.comparisonCurrentStats.passengerCount), toFa(homeCalendar.comparisonPreviousStats.passengerCount)],
              ['کشیک', toFa(homeCalendar.comparisonCurrentStats.dutyCount), toFa(homeCalendar.comparisonPreviousStats.dutyCount)],
              ['مرخصی', toFa(homeCalendar.comparisonCurrentStats.leaveCount), toFa(homeCalendar.comparisonPreviousStats.leaveCount)],
              ['ساعت کار', homeCalendar.comparisonCurrentStats.work, homeCalendar.comparisonPreviousStats.work],
              ['زیر استراحت', homeCalendar.comparisonCurrentStats.rest, homeCalendar.comparisonPreviousStats.rest]
            ].map(([label, current, previous]) => <div key={label} className="grid grid-cols-[minmax(0,1fr)_68px_68px] items-center gap-1 text-center">
              <span className="text-right text-[11px] font-bold text-[#526080]">{label}</span>
              <b data-testid={'comparison-current-' + label} className="text-[12px] font-black tabular-nums text-[#12296b]">{current}</b>
              <b data-testid={'comparison-previous-' + label} className="text-[12px] font-black tabular-nums text-[#c18e20]">{previous}</b>
            </div>)}
          </div>
        </div>
      </div>
      <div className="flex items-center justify-center gap-3 pt-1"><button type="button" aria-label="کارت قبلی" data-testid="home-card-prev" onClick={() => setHomeCardIndex((current) => (current + 2) % 3)} className="grid h-8 w-8 place-items-center rounded-full border border-[#dbe3f1] bg-white text-[#12296b] shadow-sm transition hover:-translate-x-0.5 disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button><div className="flex items-center gap-1 rounded-full border border-[#e1e7f2] bg-white p-1 shadow-[0_3px_10px_rgba(18,41,107,.06)]">{[0,1,2].map((index) => <button key={index} type="button" aria-label={'رفتن به کارت ' + toFa(index + 1)} onClick={() => setHomeCardIndex(index)} className={'h-2 rounded-full transition-all duration-300 ' + (homeCardIndex === index ? 'w-9 bg-[#d2a33b]' : 'w-2 bg-[#c5cfe6]')} />)}</div><button type="button" aria-label="کارت بعدی" data-testid="home-card-next" onClick={() => setHomeCardIndex((current) => (current + 1) % 3)} className="grid h-8 w-8 place-items-center rounded-full border border-[#dbe3f1] bg-white text-[#12296b] shadow-sm transition hover:translate-x-0.5 disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></button></div>
      <button type="button" data-testid="new-home" onClick={() => { setMonthAction('new'); setPage('months'); }} className="flex min-h-[88px] w-full items-center gap-3 rounded-[26px] bg-gradient-to-br from-[#1e3a8a] to-[#12296b] p-[18px] text-right text-white shadow-[0_10px_24px_rgba(18,41,107,.25)] transition active:scale-[.985]"><span className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-2xl bg-white/15"><Plus className="h-7 w-7" /></span><span><b className="block text-[17px] font-black">ثبت کارکرد جدید</b><small className="mt-1 block text-[13px] opacity-85">افزودن سرویس و کشیک</small></span></button>
      <div className="grid grid-cols-2 gap-3">
        <button type="button" data-testid="edit-home" onClick={() => { setMonthAction('list'); setPage('months'); }} className="flex min-h-[72px] items-center gap-3 rounded-[20px] border border-[#e3e9f4] bg-white p-3.5 text-right text-sm font-semibold text-[#12296b]"><span className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[14px] bg-[#e9effa]"><ClipboardList className="h-[18px] w-[18px]" /></span><span>سرویس‌ها</span></button>
        <button type="button" data-testid="report-home" onClick={() => openReport()} className="flex min-h-[72px] items-center gap-3 rounded-[20px] border border-[#e3e9f4] bg-white p-3.5 text-right text-sm font-semibold text-[#12296b]"><span className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[14px] bg-[#e9effa]"><Printer className="h-[18px] w-[18px]" /></span><span>چاپ کارکرد</span></button>
        <button type="button" data-testid="leave-home" onClick={() => { setLeaveMonthId(''); setLeaveDate(''); setEditingLeaveId(null); setPage('leave'); }} className="flex min-h-[72px] items-center gap-3 rounded-[20px] border border-[#e3e9f4] bg-white p-3.5 text-right text-sm font-semibold text-[#12296b]"><span className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[14px] bg-[#e9effa]"><CalendarDays className="h-[18px] w-[18px]" /></span><span>ثبت مرخصی</span></button>
        <button type="button" data-testid="backup-home" onClick={() => { setBackupMonthIds(store.months.map((month) => month.id)); setPage('backup'); }} className="flex min-h-[72px] items-center gap-3 rounded-[20px] border border-[#e3e9f4] bg-white p-3.5 text-right text-sm font-semibold text-[#12296b]"><span className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[14px] bg-[#e9effa]"><Save className="h-[18px] w-[18px]" /></span><span>پشتیبان‌گیری</span></button>
        <button type="button" data-testid="seer-home" onClick={() => setPage('seer')} className="flex min-h-[72px] items-center gap-3 rounded-[20px] border border-[#e3e9f4] bg-white p-3.5 text-right text-sm font-semibold text-[#12296b]"><span className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[14px] bg-[#e9effa]"><Sparkles className="h-[18px] w-[18px]" /></span><span>دستیار سیر</span></button>
        <button type="button" data-testid="settings-home" onClick={() => setPage('settings')} className="flex min-h-[72px] items-center gap-3 rounded-[20px] border border-[#e3e9f4] bg-white p-3.5 text-right text-sm font-semibold text-[#12296b]"><span className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[14px] bg-[#e9effa]"><Settings className="h-[18px] w-[18px]" /></span><span>تنظیمات</span></button>
        <button type="button" data-testid="wrs-home" onClick={() => { setWrsCompareMonthId(''); setWrsCompareReady(false); setWrsMonthPickerOpen(false); setPage('wrs-converter'); }} className="flex min-h-[72px] items-center gap-3 rounded-[20px] border border-[#e3e9f4] bg-white p-3.5 text-right text-sm font-semibold text-[#12296b]"><span className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[14px] bg-[#e9effa] text-[#112764]"><ArrowLeftRight className="h-[18px] w-[18px]" /></span><span>مبدل WRS</span></button>
        <button type="button" data-testid="payesh-home" onClick={() => setPage('payesh')} className="flex min-h-[72px] items-center gap-3 rounded-[20px] border border-[#e3e9f4] bg-white p-3.5 text-right text-sm font-semibold text-[#12296b]"><span className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[14px] bg-[#e9effa] text-[#112764]"><BarChart3 className="h-[18px] w-[18px]" /></span><span>پایش</span></button>
        <button type="button" data-testid="creator-home" onClick={() => setPage('creator')} className="flex min-h-[72px] items-center gap-3 rounded-[20px] border border-[#e3e9f4] bg-white p-3.5 text-right text-sm font-semibold text-[#12296b]"><span className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[14px] bg-[#e9effa]"><UserRound className="h-[18px] w-[18px]" /></span><span>سازنده</span></button>
      </div>
    </section>}

    {page === 'payesh' && <PayeshPage store={store} back={() => setPage('home')} logoSrc={remoteHomeLogoSrc} onLogoError={() => setRemoteHomeLogoSrc(null)} />}
    {page === 'wrs-converter' && <section data-testid="wrs-converter-page"><div className="space-y-4"><Card><div ref={wrsGuideRef} data-testid="wrs-guide" className="mb-3 overflow-hidden rounded-xl border border-blue-100 bg-blue-50/70"><button type="button" data-testid="wrs-guide-toggle" aria-expanded={wrsGuideOpen} onClick={() => setWrsGuideOpen((open) => !open)} className="flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2 text-right font-black text-[#12296b]"><span className="flex items-center gap-2"><ClipboardList className="h-5 w-5" />راهنمای دریافت اطلاعات</span><ChevronDown className={`h-5 w-5 transition-transform ${wrsGuideOpen ? "rotate-180" : ""}`} /></button>{wrsGuideOpen && <ol className="list-decimal space-y-2 border-t border-blue-100 px-4 py-3 pr-8 text-sm leading-7 text-slate-600"><li>وارد سامانه wrs.rai.ir شوید.</li><li>بخش «گزارش سیرهای انجام‌شده» را انتخاب کنید.</li><li>بازه زمانی موردنظر را مشخص کنید.</li><li>تمام اطلاعات جدول را انتخاب و کپی کنید. برای این کار می‌توانید از گزینه «انتخاب همه» با نگه‌داشتن انگشت روی متن استفاده کنید.</li><li>متن کپی‌شده را در کادر مربوطه در اپلیکیشن جای‌گذاری کرده و گزینه «تبدیل» را انتخاب کنید.</li></ol>}</div></Card><Card><Label>متن جدول WRS</Label><textarea data-testid="wrs-paste-input" inputMode="none" value={wrsPasteText} onChange={(event) => setWrsPasteText(event.target.value)} rows={8} dir="auto" placeholder="جدول کپی شده از سامانه را اینجا جایگذاری کنید" className="input w-full resize-none overflow-y-auto text-xs leading-6" /><div className="mt-3 grid grid-cols-3 gap-2"><Button testId="wrs-convert" className="w-full px-2" disabled={!wrsPasteText.trim()} onClick={() => { const rows = parseWrsPastedText(wrsPasteText); setWrsConvertedRows(rows); setWrsCompareMonthId(''); setWrsCompareReady(false); setNotice(rows.length ? 'تبدیل انجام شد؛ ردیف‌ها به ترتیب جدول آماده شدند.' : 'از متن واردشده ردیف معتبری پیدا نشد. کل جدول را همراه ستون‌ها کپی کن.', rows.length ? 'success' : 'warning'); }}>تبدیل</Button><Button testId="wrs-paste" kind="soft" className="w-full px-2" onClick={async () => { try { const result = await NativeClipboard.readText(); const pasted = result.text ?? ''; if (!pasted.trim()) { setNotice('متن قابل جایگذاری در کلیپ‌بورد اندروید پیدا نشد.', 'warning'); return; } setWrsPasteText(pasted); setWrsConvertedRows([]); setWrsCompareMonthId(''); setWrsCompareReady(false); setNotice('متن از کلیپ‌بورد گوشی جای‌گذاری شد.', 'success'); } catch { setNotice('خواندن کلیپ‌بورد گوشی ممکن نشد. دوباره متن را کپی کنید و جایگذاری را بزنید.', 'warning'); } }}>جایگذاری</Button><Button testId="wrs-clear" kind="danger" className="w-full px-2" onClick={() => { setWrsPasteText(''); setWrsConvertedRows([]); setWrsCompareMonthId(''); setWrsCompareReady(false); setNotice('متن جدول پاک شد.', 'success'); }}>حذف</Button></div></Card>{wrsConvertedRows.length > 0 && <Card><div className="mb-3 flex items-center justify-between gap-2"><div><h2 className="font-black text-[#12296b]">اطلاعات تبدیل‌شده</h2><p className="mt-1 text-xs text-slate-500">{toFa(wrsConvertedRows.length)} ردیف شناسایی شد</p>{(() => { const reportStamp = extractWrsReportTimestamp(wrsPasteText); return reportStamp ? <p data-testid="wrs-report-timestamp" className="mt-2 text-xs font-bold text-emerald-700">تاریخ تهیه گزارش: {reportStamp.time} <span className="mx-1">·</span> {reportStamp.date}</p> : null; })()}</div><span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">تبدیل موفق</span></div><div className="overflow-x-auto rounded-xl border border-blue-100"><table className="min-w-full text-right text-xs"><thead className="bg-[#112764] text-white"><tr>{['ردیف','شماره قطار','ساعت','تاریخ'].map((h)=><th key={h} className="whitespace-nowrap px-3 py-3">{h}</th>)}</tr></thead><tbody>{wrsConvertedRows.map((row,index)=><tr key={index} className={index%2?'bg-blue-50/60':'bg-white'}><td className="px-3 py-2.5">{toFa(row.rowNumber)}</td><td className="px-3 py-2.5 font-bold">{row.trainNumber}</td><td className="px-3 py-2.5">{row.time || '—'}</td><td className="px-3 py-2.5">{row.date || '—'}</td></tr>)}</tbody></table></div></Card>}{wrsConvertedRows.length > 0 && <Card><h2 className="mb-3 font-black text-[#12296b]">مقایسه با ماه کارکرد</h2><Label>انتخاب ماه کارکرد</Label><Picker testId="wrs-month-picker" value={store.months.find((month) => month.id === wrsCompareMonthId)?.name || ''} placeholder="برای انتخاب ماه لمس کنید" onClick={() => setWrsMonthPickerOpen(true)} />{!store.months.length && <p className="mt-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-500">هنوز ماه کارکردی ایجاد نشده است.</p>}<Button testId="wrs-compare-open" className="mt-4 w-full" onClick={() => { if (!wrsCompareMonthId) { setNotice('لطفاً ماه کارکرد را انتخاب کنید.', 'warning'); return; } setWrsCompareReady(true); }}>مقایسه با ماه کارکرد</Button>{wrsMonthPickerOpen && <Modal title="انتخاب ماه کارکرد" close={() => setWrsMonthPickerOpen(false)}><div data-testid="wrs-compare-month" className="space-y-2">{sortMonthsNewestFirst(store.months).map((month, index) => <button key={month.id} type="button" data-testid={`wrs-month-${month.id}`} onClick={() => { setWrsCompareMonthId(month.id); setWrsCompareReady(false); setWrsMonthPickerOpen(false); }} className={`flex min-h-14 w-full items-center gap-3 rounded-2xl border p-3 text-right font-black transition ${wrsCompareMonthId === month.id ? 'border-blue-700 bg-blue-700 text-white shadow-lg shadow-blue-200' : 'border-blue-100 bg-white text-[#12296b] hover:bg-blue-50'}`}><span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${index === 0 ? 'bg-blue-100 text-blue-800' : 'bg-blue-50 text-blue-700'}`}><CalendarDays className="h-5 w-5" /></span><span className="min-w-0 flex-1">{month.name}</span>{wrsCompareMonthId === month.id && <Check className="h-5 w-5 shrink-0" />}</button>)}</div>{!store.months.length && <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-500">هنوز ماه کارکردی ایجاد نشده است.</p>}</Modal>}{wrsCompareReady && wrsCompareMonthId && (() => {
  const services = store.services
    .filter((service) => service.monthId === wrsCompareMonthId && service.kind === 'passenger')
    .sort((a, b) => a.number - b.number || compareServices(a, b));
  const comparisonItems = services.flatMap((service) => [
    { service, direction: 'رفت' as const, code: service.startReserved ? 'رزرو' : service.startTrain, time: service.startTime, date: service.startDate },
    { service, direction: 'برگشت' as const, code: service.endReserved ? 'رزرو' : service.endTrain, time: service.endTime, date: service.endDate },
  ]);
  const normalizeDigits = (value: string) => toEnglishDigits(value).replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
  const normalizeTrain = (value: string) => normalizeDigits(value).replace(/\D/g, '');
  // Exact and date-mismatch matches require the shortened train code and parity.
  // A separate cautious pass can flag a number typo only with matching date,
  // parity, and route direction; ambiguous candidates remain unmatched.
  const normalizeWrsDateKey = (value: string) => {
    const parts = normalizeDigits(value).trim().replaceAll('/', '-').replaceAll('.', '-').split('-');
    const month = parts[parts.length - 2] || '';
    const day = parts[parts.length - 1] || '';
    return /^[0-9]{1,2}$/.test(month) && /^[0-9]{1,2}$/.test(day)
      ? month.padStart(2, '0') + '-' + day.padStart(2, '0')
      : '';
  };
  const unusedWrsIndexes = new Set(wrsConvertedRows.map((_, index) => index));
  const matchedWrsIndexes = new Map<number, number>();
  const dateMismatchItems = new Set<number>();
  const dateOrdinal = (key: string) => {
    const [month, day] = key.split('-').map(Number);
    return month * 32 + day;
  };

  // Pass 1: reserve every exact match first, so a date-warning candidate
  // cannot consume a WRS row that belongs to another service exactly.
  comparisonItems.forEach((item, itemIndex) => {
    const train = normalizeTrain(item.code);
    const dateKey = normalizeWrsDateKey(item.date);
    if (!train || !dateKey) return;
    const parity = Number(train.slice(-1)) % 2;
    const matchIndex = wrsConvertedRows.findIndex((row, index) => {
      if (!unusedWrsIndexes.has(index)) return false;
      const wrsTrain = normalizeTrain(row.trainNumber);
      return !!wrsTrain &&
        wrsTrain.startsWith(train) &&
        Number(wrsTrain.slice(-1)) % 2 === parity &&
        normalizeWrsDateKey(row.date) === dateKey;
    });
    if (matchIndex >= 0) {
      matchedWrsIndexes.set(itemIndex, matchIndex);
      unusedWrsIndexes.delete(matchIndex);
    }
  });

  // Pass 2: for unmatched services, show a same-train/same-parity WRS row
  // from another date as a possible date-entry mistake, never as an exact match.
  comparisonItems.forEach((item, itemIndex) => {
    if (matchedWrsIndexes.has(itemIndex)) return;
    const train = normalizeTrain(item.code);
    const dateKey = normalizeWrsDateKey(item.date);
    if (!train || !dateKey) return;
    const parity = Number(train.slice(-1)) % 2;
    const candidates = wrsConvertedRows
      .map((row, index) => ({ row, index, dateKey: normalizeWrsDateKey(row.date) }))
      .filter(({ row, index, dateKey: wrsDateKey }) => {
        if (!unusedWrsIndexes.has(index) || !wrsDateKey) return false;
        const wrsTrain = normalizeTrain(row.trainNumber);
        return !!wrsTrain &&
          wrsTrain.startsWith(train) &&
          Number(wrsTrain.slice(-1)) % 2 === parity;
      })
      .sort((a, b) => Math.abs(dateOrdinal(a.dateKey) - dateOrdinal(dateKey)) - Math.abs(dateOrdinal(b.dateKey) - dateOrdinal(dateKey)) || a.index - b.index);
    const candidate = candidates[0];
    if (candidate) {
      matchedWrsIndexes.set(itemIndex, candidate.index);
      dateMismatchItems.add(itemIndex);
      unusedWrsIndexes.delete(candidate.index);
    }
  });

  // Pass 3: detect a likely train-number typo when date, parity, and route agree.
  // Only accept an unambiguous one-to-one candidate; time is deliberately not used.
  const normalizeStation = (value: string) => normalizeSearch(value).replace(/\\s+/g, '');
  const routeMatchesDirection = (row: WrsConvertedRow, direction: 'رفت' | 'برگشت') => {
    const from = normalizeStation(row.column9);
    const to = normalizeStation(row.column11);
    const expectedFrom = direction === 'رفت' ? 'سمنان' : 'شاهرود';
    const expectedTo = direction === 'رفت' ? 'شاهرود' : 'سمنان';
    return from.includes(expectedFrom) && to.includes(expectedTo);
  };
  const numberMismatchCandidates = comparisonItems.map((item, itemIndex) => {
    if (matchedWrsIndexes.has(itemIndex)) return { itemIndex, candidates: [] as number[] };
    const train = normalizeTrain(item.code);
    const dateKey = normalizeWrsDateKey(item.date);
    if (!train || !dateKey) return { itemIndex, candidates: [] as number[] };
    const parity = Number(train.slice(-1)) % 2;
    const candidates = wrsConvertedRows.flatMap((row, rowIndex) => {
      if (!unusedWrsIndexes.has(rowIndex)) return [];
      const wrsTrain = normalizeTrain(row.trainNumber);
      if (!wrsTrain || normalizeWrsDateKey(row.date) !== dateKey) return [];
      if (Number(wrsTrain.slice(-1)) % 2 !== parity) return [];
      if (wrsTrain.startsWith(train)) return [];
      if (!routeMatchesDirection(row, item.direction)) return [];
      return [rowIndex];
    });
    return { itemIndex, candidates };
  });
  const candidateUseCounts = new Map<number, number>();
  numberMismatchCandidates.forEach(({ candidates }) => {
    if (candidates.length === 1) candidateUseCounts.set(candidates[0], (candidateUseCounts.get(candidates[0]) || 0) + 1);
  });
  const numberMismatchItems = new Set<number>();
  numberMismatchCandidates.forEach(({ itemIndex, candidates }) => {
    if (candidates.length !== 1 || candidateUseCounts.get(candidates[0]) !== 1) return;
    const rowIndex = candidates[0];
    if (!unusedWrsIndexes.has(rowIndex)) return;
    matchedWrsIndexes.set(itemIndex, rowIndex);
    numberMismatchItems.add(itemIndex);
    unusedWrsIndexes.delete(rowIndex);
  });

  const matchedWrsRows = comparisonItems.map((_, itemIndex) => {
    const matchIndex = matchedWrsIndexes.get(itemIndex);
    return matchIndex === undefined ? null : wrsConvertedRows[matchIndex];
  });
  const extraWrsRows = wrsConvertedRows.filter((_, index) => unusedWrsIndexes.has(index));
  // Keep Seyrbook service order as the comparison backbone, while placing
  // unmatched WRS rows at their date position instead of dumping every extra
  // row at the bottom. This lets an earlier WRS-only row (e.g. 3182 on 08-15)
  // appear before the first Seyrbook service on 08-16.
  const displayItems: Array<{ kind: 'comparison'; itemIndex: number } | { kind: 'extra'; row: typeof wrsConvertedRows[number] }> = [];
  const datedExtras = extraWrsRows.map((row, index) => ({ row, index, dateKey: normalizeWrsDateKey(row.date) }))
    .sort((a, b) => (a.dateKey && b.dateKey ? dateOrdinal(a.dateKey) - dateOrdinal(b.dateKey) : a.dateKey ? -1 : b.dateKey ? 1 : a.index - b.index) || a.index - b.index);
  let extraCursor = 0;
  comparisonItems.forEach((item, itemIndex) => {
    const itemDateKey = normalizeWrsDateKey(item.date);
    while (extraCursor < datedExtras.length && itemDateKey && datedExtras[extraCursor].dateKey &&
      dateOrdinal(datedExtras[extraCursor].dateKey) <= dateOrdinal(itemDateKey)) {
      displayItems.push({ kind: 'extra', row: datedExtras[extraCursor].row });
      extraCursor += 1;
    }
    displayItems.push({ kind: 'comparison', itemIndex });
  });
  while (extraCursor < datedExtras.length) {
    displayItems.push({ kind: 'extra', row: datedExtras[extraCursor].row });
    extraCursor += 1;
  }
  const totalItems = displayItems.length;
  return <div className="mt-4 space-y-3">
    {Array.from({ length: totalItems }, (_, index) => {
      const entry = displayItems[index];
      const item = entry?.kind === 'comparison' ? comparisonItems[entry.itemIndex] : undefined;
      const row = entry?.kind === 'comparison' ? matchedWrsRows[entry.itemIndex] : entry?.row;
      const hasSeyrbook = !!item && !!(item.code || item.time || item.date);
      const hasWrs = !!row;
      const hasDateMismatch = entry?.kind === 'comparison' && dateMismatchItems.has(entry.itemIndex);
      const hasNumberMismatch = entry?.kind === 'comparison' && numberMismatchItems.has(entry.itemIndex);
      const hasWarning = hasDateMismatch || hasNumberMismatch;
      return <div key={item ? item.service.id + '-' + item.direction : 'wrs-extra-' + index} className={`rounded-xl border p-3 ${hasWarning ? 'border-amber-300 bg-amber-50/40' : 'border-blue-100 bg-white'}`}>
        <div className="mb-2 flex items-center justify-between gap-3">
          <b className="shrink-0 text-right text-base text-[#12296b]">{item ? 'سرویس ' + toFa(item.service.number) + ' – ' + item.direction : 'ردیف اضافه'}</b>
          <span className="min-w-0 text-left text-sm font-bold leading-6 text-slate-600">{hasWrs ? [row.column9, row.column11].filter(Boolean).join(' - ') : ''}</span>
        </div>
        {hasDateMismatch && <div className="mb-3 rounded-lg border border-amber-300 bg-amber-100 px-3 py-2 text-sm font-bold leading-6 text-amber-900"><span className="block">⚠️ احتمال اشتباه در تاریخ ثبت سرویس</span><span>تاریخ ثبت‌شده در سیربوک: {wrsDisplayDate(item.date || '')} · تاریخ WRS: {row.date || '—'}</span></div>}
        {hasNumberMismatch && <div className="mb-3 rounded-lg border border-amber-300 bg-amber-100 px-3 py-2 text-sm font-bold leading-6 text-amber-900"><span className="block">⚠️ احتمال اشتباه در شماره قطار</span><span>شماره ثبت‌شده در سیربوک: {item.code} · شماره WRS: {row.trainNumber}</span><span className="block">تاریخ و مسیر یکسان است؛ شماره‌ها را بررسی کنید.</span></div>}
        {!hasSeyrbook && <div data-testid="wrs-missing-seyrbook" className="mb-3 rounded-lg border border-amber-300 bg-amber-100 px-3 py-2 text-sm font-bold leading-6 text-amber-900">⚠️ این مورد در سیربوک ثبت نشده است.</div>}
        {!hasWrs && <div data-testid="wrs-missing-system" className="mb-3 rounded-lg border border-amber-300 bg-amber-100 px-3 py-2 text-sm font-bold leading-6 text-amber-900">⚠️ اطلاعات این مورد در سامانه WRS پیدا نشد.</div>}
        <div className="space-y-3 text-center text-sm">
          <div className="flex flex-col items-center gap-2">
            <b className="text-base text-[#112764]">سیربوک</b>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <div className="flex w-[76px] flex-col items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/60 px-2 py-2"><span className="text-xs text-slate-500">کد قطار</span><b className="text-base text-slate-800">{hasSeyrbook ? (item.code || '—') : 'ثبت نشده'}</b></div>
              <div className="flex w-[76px] flex-col items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/60 px-2 py-2"><span className="text-xs text-slate-500">ساعت</span><b className="text-base text-slate-800">{hasSeyrbook ? (item.time || '—') : 'ثبت نشده'}</b></div>
              <div className="flex w-[76px] flex-col items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/60 px-2 py-2"><span className="text-xs text-slate-500">تاریخ</span><b className="text-base text-slate-800">{hasSeyrbook ? wrsDisplayDate(item.date || '') : 'ثبت نشده'}</b></div>
            </div>
          </div>
          <div className="flex flex-col items-center gap-2">
            <b className="text-base text-[#112764]">سامانه</b>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <div className="flex w-[76px] flex-col items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-2"><span className="text-xs text-slate-500">کد قطار</span><b className="text-base text-slate-800">{hasWrs ? row.trainNumber : 'پیدا نشد'}</b></div>
              <div className="flex w-[76px] flex-col items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-2"><span className="text-xs text-slate-500">ساعت</span><b className="text-base text-slate-800">{hasWrs ? (row.time || '—') : 'پیدا نشد'}</b></div>
              <div className="flex w-[76px] flex-col items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-2"><span className="text-xs text-slate-500">تاریخ</span><b className="text-base text-slate-800">{hasWrs ? (row.date || '—') : 'پیدا نشد'}</b></div>
            </div>
          </div>
        </div>
      </div>;
    })}
    {totalItems === 0 && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">در این ماه قطاری در سیربوک یا WRS پیدا نشد.</p>}
  </div>;
})()}</Card>}</div></section>}

{page === 'settings' && <section data-testid="settings-page"><Header title="تنظیمات" back={() => setPage('home')} logoSrc={remoteHomeLogoSrc} onLogoError={() => setRemoteHomeLogoSrc(null)} /><div className="space-y-4"><Card><div className="mb-4"><h2 className="font-black">اطلاعات هویتی گزارش</h2><p className="mt-1 text-xs leading-6 text-slate-500">این اطلاعات در سربرگ فایل‌های خروجی گزارش نمایش داده می‌شوند.</p></div><div className="space-y-4"><div className="min-w-0"><Label>نام و نام خانوادگی</Label><div className="flex min-w-0 items-center gap-1"><input data-testid="report-full-name" value={reportInfo.fullName} disabled={!!savedName} onChange={(event) => setReportInfo((current) => ({ ...current, fullName: event.target.value }))} className="input min-w-0 flex-1 disabled:bg-slate-100 disabled:text-slate-800 disabled:opacity-100" placeholder="نام و نام خانوادگی" /><button type="button" data-testid="add-report-name" aria-label="ذخیره نام و نام خانوادگی" onClick={() => saveReportField('fullName')} className="grid h-11 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 font-black text-emerald-700 hover:bg-emerald-100"><Save className="h-5 w-5" /></button><button type="button" data-testid="remove-report-name" aria-label="حذف نام و نام خانوادگی ذخیره‌شده" onClick={() => deleteReportField('fullName')} className="grid h-11 w-10 shrink-0 place-items-center rounded-xl bg-red-50 font-black text-red-700 hover:bg-red-100"><Trash2 className="h-5 w-5" /></button></div></div><div className="min-w-0"><Label>کد انحصاری</Label><div className="flex min-w-0 items-center gap-1"><input data-testid="report-personal-code" inputMode="numeric" value={reportInfo.personalCode} disabled={!!savedCode} onChange={(event) => setReportInfo((current) => ({ ...current, personalCode: toFa(digitsOnly(event.target.value)) }))} className="input min-w-0 flex-1 disabled:bg-slate-100 disabled:text-slate-800 disabled:opacity-100" placeholder="کد انحصاری" /><button type="button" data-testid="add-report-code" aria-label="ذخیره کد انحصاری" onClick={() => saveReportField('personalCode')} className="grid h-11 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 font-black text-emerald-700 hover:bg-emerald-100"><Save className="h-5 w-5" /></button><button type="button" data-testid="remove-report-code" aria-label="حذف کد انحصاری ذخیره‌شده" onClick={() => deleteReportField('personalCode')} className="grid h-11 w-10 shrink-0 place-items-center rounded-xl bg-red-50 font-black text-red-700 hover:bg-red-100"><Trash2 className="h-5 w-5" /></button></div></div></div></Card><Card><div className="flex min-h-14 items-center justify-between gap-3"><span className="min-w-0"><b className="block font-black">ثبت شماره دیزل در سرویس‌های مسافری</b><small className="mt-1 block text-xs leading-6 text-slate-500">با فعال‌کردن این گزینه، فیلد شماره دیزل رفت و برگشت در فرم ثبت سرویس نمایش داده می‌شود.</small></span><button type="button" data-testid="enable-diesel-fields" role="switch" aria-checked={showDieselFields} onClick={() => setShowDieselFields((value) => !value)} className={`relative h-8 w-14 shrink-0 rounded-full p-1 transition-colors duration-200 ${showDieselFields ? 'bg-[#112764]' : 'bg-slate-400'}`}><span className={`flex h-6 w-6 items-center justify-center rounded-full bg-white shadow transition-transform duration-200 ${showDieselFields ? '-translate-x-6' : 'translate-x-0'}`}>{showDieselFields ? <Check className="h-3.5 w-3.5 text-[#112764]" strokeWidth={3} /> : <X className="h-3.5 w-3.5 text-slate-500" strokeWidth={3} />}</span></button></div></Card><Card><button type="button" data-testid="open-print-settings" onClick={() => setModal('print-settings')} className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-blue-50 px-4 py-3 text-right text-blue-950 transition hover:bg-blue-100 active:scale-[.99]"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-700 text-white"><Settings className="h-5 w-5" /></span><span className="min-w-0 flex-1"><b className="block font-black">تنظیمات چاپ</b><small className="mt-0.5 block text-xs text-blue-700">{toFa(selectedPrintColumns.length)} ستون از {toFa(PRINT_COLUMNS.length)} ستون انتخاب شده</small></span><ChevronLeft className="h-5 w-5 shrink-0 text-blue-400" /></button></Card></div></section>}
    {page === 'months' && <section><Header title="ماه‌های کارکرد" back={() => setPage('home')} logoSrc={remoteHomeLogoSrc} onLogoError={() => setRemoteHomeLogoSrc(null)} /><Button testId="add-month" className="mb-5 w-full" onClick={() => { setActiveMonth(null); setMonthName(''); setModal('month'); }}><Plus className="inline h-5 w-5" /> ایجاد ماه کارکرد</Button><p className="mb-4 text-sm leading-7 text-slate-500">{monthAction === 'new' ? 'برای ثبت سرویس، ماه کارکرد را انتخاب کنید.' : 'برای مشاهده سرویس‌ها، ماه کارکرد را انتخاب کنید.'}</p><div className="space-y-3">{sortMonthsNewestFirst(store.months).map((item, index) => <div key={item.id} className={`month-card relative z-0 flex min-w-0 items-center gap-2 rounded-3xl border p-2 focus-within:z-20 ${index === 0 ? "border-[#c18e20]/70 bg-gradient-to-br from-[#d2a33b]/[0.22] via-white/95 to-[#c18e20]/[0.14] shadow-[0_0_26px_rgba(193,142,32,0.42)] ring-2 ring-[#d2a33b]/45 backdrop-blur-sm" : "border-blue-100 bg-white shadow-sm"}`}><button type="button" data-testid={`month-${item.id}`} onClick={() => openMonth(item)} className={`flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-2xl px-2 text-right font-black ${index === 0 ? "hover:bg-[#d2a33b]/[0.16]" : "hover:bg-blue-50"}`}><span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${"bg-blue-50 text-blue-700"}`}><CalendarDays className="h-5 w-5" /></span><span className="min-w-0 truncate">{item.name}</span><ChevronLeft className={`me-auto shrink-0 ${"text-slate-400"}`} /></button><ActionMenu label={`گزینه‌های ماه ${item.name}`} testId={`month-menu-${item.id}`}><MenuButton testId={`rename-${item.id}`} onClick={() => { setActiveMonth(item); setMonthName(item.name); setModal('rename'); }}><Pencil className="h-4 w-4" /> ویرایش</MenuButton><MenuButton testId={`delete-month-${item.id}`} danger onClick={() => { setActiveMonth(item); setModal('delete-month'); }}><Trash2Icon /> حذف</MenuButton></ActionMenu></div>)}{!store.months.length && <Card className="py-12 text-center text-sm font-bold text-slate-500">هنوز ماه کارکردی ایجاد نشده است.</Card>}</div></section>}
    {page === 'leave' && <section><Header title="ثبت مرخصی" back={() => setPage('home')} logoSrc={remoteHomeLogoSrc} onLogoError={() => setRemoteHomeLogoSrc(null)} /><div className="space-y-4"><Card><h2 className="mb-3 font-black">انتخاب ماه کارکرد</h2><div data-testid="leave-portal-reminder" role="note" dir="rtl" className="mb-4 flex items-center gap-3 rounded-2xl border border-amber-200 bg-gradient-to-l from-amber-50 via-yellow-50 to-white p-3 shadow-sm"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-100"><AlertTriangle className="h-6 w-6 text-amber-600" style={{ transformOrigin: '50% 16%', animation: 'warningSwing 1.4s ease-in-out infinite' }} /></span><p className="text-sm font-bold leading-7 text-amber-950">یادآوری مهم: لطفاً مرخصی‌های خود را حتماً در سامانه پورتال راه‌آهن به نشانی <span dir="ltr" className="inline-block font-black text-blue-800">pportal.rai.ir</span> ثبت کنید.</p></div>{store.months.length ? <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{sortMonthsNewestFirst(store.months).map((month) => <button key={month.id} type="button" data-testid={`leave-month-${month.id}`} onClick={() => { setLeaveMonthId(month.id); if (!editingLeaveId) setLeaveDate(''); }} className={`min-h-12 rounded-2xl border px-4 text-right font-bold ${leaveMonthId === month.id ? 'border-blue-700 bg-blue-700 text-white' : 'border-blue-100 bg-blue-50 text-blue-900 hover:bg-blue-100'}`}>{month.name}</button>)}</div> : <div><p className="mb-3 text-sm text-slate-500">هنوز ماهی ایجاد نشده است.</p><Button testId="leave-create-month" onClick={() => { setMonthAction('list'); setPage('months'); }}>ایجاد ماه کارکرد</Button></div>}</Card>{leaveMonthId && store.months.some((month) => month.id === leaveMonthId) && <><Card><h2 className="mb-3 font-black">{editingLeaveId ? 'ویرایش روز مرخصی (برای انتقال، ماه دیگری انتخاب کنید)' : 'افزودن روز مرخصی'}</h2><Label>تاریخ مرخصی</Label><Picker testId="leave-date" value={leaveDate} onClick={() => setModal('leave-date')} /><p className="mt-2 text-sm text-slate-500">برای هر روز یک تاریخ جداگانه ثبت کنید. هر روز معادل ۸ ساعت کارکرد ماهانه است.</p><div className="mt-4 flex flex-wrap gap-2"><Button testId="save-leave" onClick={saveLeave}>{editingLeaveId ? 'ذخیره تغییرات' : 'ثبت روز مرخصی'}</Button>{editingLeaveId && <Button testId="cancel-leave-edit" kind="soft" onClick={() => { setEditingLeaveId(null); setLeaveDate(''); }}>انصراف</Button>}</div></Card><Card><h2 className="mb-3 font-black">روزهای مرخصی ({toFa(monthLeaves.length)})</h2><div className="space-y-2">{monthLeaves.map((leave) => <div key={leave.id} className="flex flex-wrap items-center gap-2 rounded-2xl border border-blue-100 bg-blue-50 p-3"><span data-testid={`leave-item-${leave.id}`} className="flex min-w-0 flex-1 flex-col gap-1 font-bold"><span>{leave.date}</span><span>۸ ساعت</span></span><Button testId={`edit-leave-${leave.id}`} kind="soft" className="border border-blue-200" onClick={() => { setEditingLeaveId(leave.id); setLeaveDate(leave.date); }}>ویرایش</Button><Button testId={`delete-leave-${leave.id}`} kind="danger" onClick={() => { setPendingDeletion({ kind: 'leave', id: leave.id }); setModal('confirm-delete'); }}>حذف</Button></div>)}{!monthLeaves.length && <p className="text-sm text-slate-500">برای این ماه هنوز مرخصی ثبت نشده است.</p>}</div></Card><Stats value={getStats(store.services.filter((service) => service.monthId === leaveMonthId), monthLeaves)} listLayout /></>}</div></section>}
    {page === 'choose-service' && <section className="flex min-h-[calc(100dvh-9rem)] flex-col"><Header title="ثبت فعالیت" back={() => setPage(chooserFromList ? 'list' : 'months')} logoSrc={remoteHomeLogoSrc} onLogoError={() => setRemoteHomeLogoSrc(null)} /><div className="flex flex-1 flex-col justify-center"><div className="space-y-3"><p className="mb-4 text-sm leading-7 text-slate-600">نوع فعالیت موردنظر را انتخاب کنید.</p><button type="button" data-testid="choose-passenger" onClick={() => { setForm(emptyService(monthId, nextServiceNumber)); setEditing(false); setPage('form'); }} className="home-access-card min-h-16 w-full"><span className="home-access-icon"><TrainFront className="h-6 w-6" /></span><span className="min-w-0"><b className="block text-base font-black text-slate-900">مسافری</b></span><ChevronLeft className="me-auto h-5 w-5 text-slate-300" /></button><button type="button" data-testid="choose-duty" onClick={() => { setForm({ ...emptyService(monthId, nextServiceNumber), kind: 'duty' }); setEditing(false); setPage('form'); }} className="home-access-card min-h-16 w-full"><span className="home-access-icon"><Clock3 className="h-6 w-6" /></span><span className="min-w-0"><b className="block text-base font-black text-slate-900">کشیک</b></span><ChevronLeft className="me-auto h-5 w-5 text-slate-300" /></button><button type="button" data-testid="choose-freight" disabled aria-disabled="true" className="home-access-card min-h-16 w-full cursor-not-allowed border border-blue-100 bg-blue-50/70"><span className="home-access-icon bg-blue-100 text-blue-400"><TrainFront className="h-6 w-6" /></span><span className="min-w-0"><b className="block text-base font-black text-slate-500">باری</b><small className="mt-0.5 block text-xs text-slate-400">در حال ساخت</small></span><ChevronLeft className="me-auto h-5 w-5 text-slate-300/70" /></button></div></div></section>}
    {page === 'form' && <section><Header title={form.kind === 'duty' ? (editing ? 'ویرایش کشیک' : 'ثبت کشیک') : (editing ? 'ویرایش سرویس' : 'ثبت سرویس جدید')} back={() => setPage(editing ? 'list' : 'choose-service')} logoSrc={remoteHomeLogoSrc} onLogoError={() => setRemoteHomeLogoSrc(null)} /><div className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-blue-100 bg-blue-50 px-4 py-3"><div className="min-w-0"><p className="text-xs text-blue-600">ماه کارکرد</p><p className="truncate font-black text-blue-950">{selectedMonth?.name || '—'}</p></div><span className="rounded-xl bg-white px-3 py-2 text-xs font-black text-blue-800">{form.kind === 'duty' ? 'کشیک' : `سرویس شماره ${toFa(form.number)}`}</span></div><div className="space-y-4 pb-24"><Card className="py-3"><div className="flex min-w-0 items-center gap-2"><div className="flex w-24 shrink-0 items-center gap-1 text-sm font-bold text-slate-700"><span>همکار</span><span className="rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] text-red-600">اجباری</span></div><input data-form-focus="colleague" data-testid="colleague" enterKeyHint="next" value={form.colleague} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); focusNextServiceField('colleague'); } }} onChange={(event) => setServiceField('colleague', event.target.value)} placeholder="نام همکار را وارد کنید" className="input min-w-0 flex-1" /><button type="button" data-testid="colleague-microphone" aria-label="ثبت نام همکار با گفتار فارسی" title="گفتن نام همکار" onClick={() => void listenForColleague()} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-blue-100 bg-blue-50 text-blue-800 transition hover:bg-blue-100 active:scale-95"><Mic className="h-5 w-5" /></button></div></Card>{form.kind === 'duty' ? <Card><h2 className="mb-3 flex items-center gap-2 font-black"><span>نوع کشیک</span><span className="rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] text-red-600">اجباری</span></h2><div className="grid grid-cols-2 gap-2">{(['دپو', 'مانور'] as const).map((type, index) => <button key={type} type="button" data-form-focus={index === 0 ? 'duty-type' : undefined} data-testid={`duty-type-${type}`} onClick={() => { setForm((current) => ({ ...current, dutyType: type })); focusNextServiceField('duty-type'); }} className={`min-h-12 rounded-xl border px-3 font-black ${form.dutyType === type ? 'border-blue-700 bg-blue-700 text-white' : 'border-blue-100 bg-blue-50 text-blue-900'}`}>{type}</button>)}</div><div className="mt-4 space-y-3"><div className="flex min-w-0 items-center gap-2"><div className="flex w-24 shrink-0 items-center gap-1 text-sm font-bold text-slate-700"><span>تاریخ شروع</span><span className="rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] text-red-600">اجباری</span></div><Picker testId="date-شروع" focusKey="duty-start-date" value={form.startDate} onClick={() => { setDateTarget('startDate'); setModal('date'); }} /></div><div className="flex min-w-0 items-center gap-2"><div className="flex w-24 shrink-0 items-center gap-1 text-sm font-bold text-slate-700"><span>ساعت شروع</span></div><Picker testId="time-شروع" focusKey="duty-start-time" value={form.startTime} onClick={() => { setTimeTarget('startTime'); setModal('time'); }} clock /></div><div className="flex min-w-0 items-center gap-2"><div className="flex w-24 shrink-0 items-center gap-1 text-sm font-bold text-slate-700"><span>تاریخ پایان</span></div><Picker testId="date-پایان" focusKey="duty-end-date" value={form.endDate} onClick={() => { setDateTarget('endDate'); setModal('date'); }} /></div><div className="flex min-w-0 items-center gap-2"><div className="flex w-24 shrink-0 items-center gap-1 text-sm font-bold text-slate-700"><span>ساعت پایان</span></div><Picker testId="time-پایان" focusKey="duty-end-time" value={form.endTime} onClick={() => { setTimeTarget('endTime'); setModal('time'); }} clock /></div><div className="flex items-center justify-between gap-3 border-t border-blue-100 pt-3"><span className="text-sm font-bold text-slate-700">به این کشیک غذا تعلق می‌گیرد؟</span><button type="button" data-testid="duty-food-toggle" role="switch" aria-checked={Boolean(form.foodEligible)} onClick={() => setForm((current) => ({ ...current, foodEligible: !current.foodEligible }))} className={`relative h-8 w-14 shrink-0 rounded-full p-1 transition-colors duration-200 ${form.foodEligible ? 'bg-[#112764]' : 'bg-slate-400'}`}><span className={`flex h-6 w-6 items-center justify-center rounded-full bg-white shadow transition-transform duration-200 ${form.foodEligible ? '-translate-x-6' : 'translate-x-0'}`}>{form.foodEligible ? <Check className="h-3.5 w-3.5 text-[#112764]" strokeWidth={3} /> : <X className="h-3.5 w-3.5 text-slate-500" strokeWidth={3} />}</span></button></div></div></Card> : <><TripCard kind="رفت" date={form.startDate} code={form.startTrain} reserved={form.startReserved} reservedChange={(value) => setServiceField('startReserved', value)} time={form.startTime} dieselNumber={form.startDiesel} showDiesel={showDieselFields} dieselChange={(value) => setServiceField('startDiesel', value)} dateClick={() => { setDateTarget('startDate'); setModal('date'); }} timeClick={() => { setTimeTarget('startTime'); setModal('time'); }} codeChange={(value) => setServiceField('startTrain', toFa(digitsOnly(value)))} /><TripCard kind="برگشت" date={form.endDate} code={form.endTrain} reserved={form.endReserved} reservedChange={(value) => setServiceField('endReserved', value)} time={form.endTime} dieselNumber={form.endDiesel} showDiesel={showDieselFields} dieselChange={(value) => setServiceField('endDiesel', value)} dateClick={() => { setDateTarget('endDate'); setModal('date'); }} timeClick={() => { setTimeTarget('endTime'); setModal('time'); }} codeChange={(value) => setServiceField('endTrain', toFa(digitsOnly(value)))} /></>}<Card><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-black">جمع ساعت کار</h2><p className="mt-1 text-xs leading-6 text-slate-500">مقدار پیشنهادی را می‌توانید دستی اصلاح کنید.</p></div><Button testId="recalculate" kind="soft" onClick={() => setForm((current) => ({ ...current, workDuration: workDuration(current.startDate, current.startTime, current.endDate, current.endTime), manual: false }))}><RotateCcw className="inline h-4 w-4" /> محاسبه مجدد</Button></div><Picker testId="work-time" focusKey="work-time" value={form.workDuration} clock onClick={() => { setTimeTarget('workDuration'); setModal('time'); }} placeholder="ثبت یا ویرایش جمع ساعت" /></Card><Card><Label>توضیحات</Label><textarea data-form-focus="notes" data-testid="notes" enterKeyHint="done" value={form.notes} onChange={(event) => setServiceField('notes', event.target.value)} className="input min-h-28" placeholder="توضیحات اختیاری سرویس" /></Card><div className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mx-auto w-full max-w-3xl px-4 sm:px-6 lg:px-8"><div className="rounded-[22px] bg-white/95 p-2 shadow-xl ring-1 ring-blue-100 backdrop-blur"><Button testId="save-service" className="w-full py-3" onClick={saveService}><Check className="inline h-5 w-5" /> {editing ? 'ثبت تغییرات' : 'ثبت'}</Button></div></div></div></section>}
    {page === 'list' && <section><Header title="سرویس‌های ثبت شده" back={() => setPage('months')} compact logoSrc={remoteHomeLogoSrc} onLogoError={() => setRemoteHomeLogoSrc(null)} /><div className="mb-3 flex justify-center"><b className="inline-flex max-w-full items-center justify-center break-words rounded-xl bg-[#112764] px-5 py-2.5 text-center text-base font-black text-white">{selectedMonth?.name}</b></div><div className="relative mb-4"><input data-testid="search" value={search} onChange={(event) => setSearch(event.target.value)} className="input" placeholder="جست‌وجو در تاریخ، همکار یا کد قطار" /></div><Stats value={getStats(filteredServices, store.leaves.filter((leave) => leave.monthId === monthId))} listLayout /><div className="my-5 flex flex-wrap items-center justify-between gap-3"><b>فهرست سرویس‌ها</b><Button testId="new-service" onClick={() => { setChooserFromList(true); setPage('choose-service'); }}><Plus className="inline h-4 w-4" /> ثبت سرویس جدید</Button></div><div className="space-y-4">{filteredServices.map((service) => <ServiceCard key={service.id} service={service} edit={() => { setForm({ ...service, foodEligible: service.kind === 'duty' ? service.foodCount > 0 : false }); setEditing(true); setPage('form'); }} remove={() => { setServiceToDelete(service); setModal('delete-service'); }} />)}{!filteredServices.length && <Card className="py-12 text-center"><p className="text-sm font-bold text-slate-500">هنوز سرویسی ثبت نشده است.</p><Button testId="empty-new-service" className="mt-4" onClick={() => { setChooserFromList(true); setPage('choose-service'); }}><Plus className="inline h-4 w-4" /> ثبت سرویس جدید</Button></Card>}</div></section>}
    {page === 'report' && <section><Header title="گزارش خروجی" back={() => setPage('list')} logoSrc={remoteHomeLogoSrc} onLogoError={() => setRemoteHomeLogoSrc(null)} /><div className="space-y-4"><Card><div className="mb-3"><h2 className="font-black">محدوده گزارش</h2></div><div className="grid grid-cols-2 gap-3"><div className="rounded-xl bg-blue-50 p-3"><Label>از تاریخ</Label><div className="mt-2"><Picker testId="report-from-date" value={reportInfo.fromDate} placeholder="انتخاب تاریخ" smallText onClick={() => { setReportDateTarget('fromDate'); setModal('report-date'); }} /></div></div><div className="rounded-xl bg-blue-50 p-3"><Label>تا تاریخ</Label><div className="mt-2"><Picker testId="report-to-date" value={reportInfo.toDate} placeholder="انتخاب تاریخ" smallText onClick={() => { setReportDateTarget('toDate'); setModal('report-date'); }} /></div></div></div></Card><Card><div className="mb-4"><h2 className="font-black">انتخاب ماه کارکرد و نوع خروجی</h2><p className="mt-1 text-xs leading-6 text-slate-500">ابتدا ماه کارکرد موردنظر و سپس نوع فایل خروجی را انتخاب کنید.</p></div><p className="mb-2 text-sm font-extrabold text-slate-700">۱. ماه کارکرد</p><div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{sortMonthsNewestFirst(store.months).map((month) => <button key={month.id} type="button" data-testid={`output-month-${month.id}`} onClick={() => { setReportMonthId(month.id); }} className={`flex min-h-12 items-center gap-3 rounded-2xl border p-3 text-right font-black transition active:scale-[.99] ${reportMonthId === month.id ? 'border-blue-700 bg-blue-700 text-white shadow-lg shadow-blue-200' : 'border-blue-100 bg-white hover:bg-blue-50'}`}><CalendarDays className={`h-5 w-5 shrink-0 ${reportMonthId === month.id ? 'text-white' : 'text-blue-700'}`} /><span className="min-w-0 flex-1 truncate">{month.name}</span>{reportMonthId === month.id && <Check className="h-5 w-5 shrink-0" />}</button>)}</div>{!store.months.length && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-center text-sm font-bold text-amber-800">هنوز ماه کارکردی برای گرفتن خروجی وجود ندارد.</p>}<p className="mb-2 mt-5 text-sm font-extrabold text-slate-700">۲. نوع خروجی</p><div className="grid grid-cols-1 gap-2 min-[440px]:grid-cols-3">{outputOptions.map((option) => <button type="button" key={option.kind} data-testid={option.testId} onClick={() => setOutputKind(option.kind)} className={`flex min-h-12 items-center justify-center gap-2 rounded-2xl border px-3 text-sm font-extrabold transition active:scale-[.98] ${outputKind === option.kind ? 'border-blue-700 bg-blue-700 text-white shadow-lg shadow-blue-200' : 'border-blue-100 bg-blue-50 text-blue-800 hover:bg-blue-100'}`}>{option.icon}{option.label}</button>)}</div>{reportMonthId && !rowsForReport.length && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-center text-sm font-bold text-amber-800">برای این ماه سرویس یا مرخصی برای گزارش وجود ندارد.</p>}<Button testId="generate-output" disabled={outputBusy || !outputKind || !reportMonthId || !rowsForReport.length} className="mt-5 w-full py-3" onClick={startSelectedOutput}><Download className="inline h-5 w-5" /> {outputKind ? `ساخت ${outputOptions.find((option) => option.kind === outputKind)?.label}` : 'نوع خروجی را انتخاب کنید'}</Button></Card>{reportMonthId && <Stats value={getStats(reportItems, reportLeaves)} listLayout />}</div></section>}
    {page === 'backup' && <section><Header title="پشتیبان" back={() => setPage('home')} logoSrc={remoteHomeLogoSrc} onLogoError={() => setRemoteHomeLogoSrc(null)} /><div className="space-y-4"><Card><div className="mb-4 flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-blue-50 text-blue-700"><ShieldCheck className="h-6 w-6" /></span><div><h2 className="font-black">پشتیبان‌گیری</h2><p className="mt-3 text-sm leading-7 text-slate-500">ماه‌هایی را انتخاب کنید که باید با تمام سرویس‌ها و جزئیاتشان در فایل پشتیبان قرار بگیرند.</p></div></div><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><b className="text-sm">انتخاب ماه برای پشتیبان‌گیری</b><button type="button" data-testid="backup-select-all" onClick={() => setBackupMonthIds(backupMonthIds.length === store.months.length ? [] : store.months.map((month) => month.id))} className="min-h-11 rounded-xl bg-blue-50 px-3 text-sm font-black text-blue-800 hover:bg-blue-100">{backupMonthIds.length === store.months.length && store.months.length ? 'حذف انتخاب همه' : 'انتخاب همه'}</button></div><div className="space-y-2">{sortMonthsNewestFirst(store.months).map((month) => { const checked = backupMonthIds.includes(month.id); const count = store.services.filter((service) => service.monthId === month.id).length; return <label key={month.id} className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border px-3 py-2.5 transition ${checked ? 'border-blue-200 bg-blue-50' : 'border-slate-200 bg-white'}`}><input data-testid={`backup-month-${month.id}`} type="checkbox" checked={checked} onChange={() => setBackupMonthIds((current) => current.includes(month.id) ? current.filter((id) => id !== month.id) : [...current, month.id])} /><span className="min-w-0 flex-1"><b className="block truncate text-sm">{month.name}</b><small className="text-slate-500">{toFa(count)} سرویس</small></span>{checked && <Check className="h-5 w-5 text-blue-700" />}</label>; })}{!store.months.length && <p className="rounded-2xl bg-amber-50 p-4 text-center text-sm font-bold text-amber-800">هنوز ماهی برای پشتیبان‌گیری وجود ندارد.</p>}</div><Button testId="create-backup" disabled={!backupMonthIds.length} className="mt-5 w-full py-3" onClick={createBackup}><Download className="inline h-5 w-5" /> ایجاد فایل پشتیبان</Button></Card><Card><div className="flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-700"><Upload className="h-6 w-6" /></span><div><h2 className="font-black">فراخوانی</h2><p className="mt-1 text-sm leading-7 text-slate-500">فایل پشتیبان ثبت سرویس را از حافظه گوشی انتخاب کنید. فایل پیش از هر تغییری بررسی می‌شود.</p></div></div><input ref={backupInputRef} data-testid="backup-file-input" type="file" accept="application/json,.json" className="hidden" onChange={(event) => void chooseBackupFile(event.target.files?.[0])} /><Button testId="choose-backup-file" kind="soft" className="mt-5 w-full py-3" onClick={() => backupInputRef.current?.click()}><Upload className="inline h-5 w-5" /> انتخاب فایل پشتیبان</Button><p className="mt-3 text-xs leading-6 text-slate-500">اطلاعات فعلی بدون انتخاب و تأیید صریح شما حذف یا جایگزین نمی‌شوند.</p></Card></div></section>}
    {page === 'seer' && <section data-testid="seer-page"><Header title="دستیار سیر" back={() => setPage('home')} logoSrc={remoteHomeLogoSrc} onLogoError={() => setRemoteHomeLogoSrc(null)} /><button type="button" data-testid="food-plan-open" onClick={() => setPage('food')} className="home-access-card"><span className="home-access-icon"><Utensils className="h-6 w-6" /></span><span className="min-w-0"><b className="block text-base font-black text-slate-900">برنامه غذایی</b></span><ChevronLeft className="me-auto h-5 w-5 shrink-0 text-slate-300" /></button><button type="button" data-testid="brake-open" onClick={() => setPage('brake')} className="home-access-card mt-3"><span className="home-access-icon"><BarChart3 className="h-6 w-6" /></span><span className="min-w-0"><b className="block text-base font-black text-slate-900">درصد ترمز قطار مسافری</b></span><ChevronLeft className="me-auto h-5 w-5 shrink-0 text-slate-300" /></button><button type="button" data-testid="siemens-cold-double-open" onClick={() => setPage('siemens-cold-double')} className="home-access-card mt-3"><span className="home-access-icon"><TrainFront className="h-6 w-6" /></span><span className="min-w-0"><b className="block text-base font-black text-slate-900">طریقه دوبله سرد لکوموتیو زیمنس</b></span><ChevronLeft className="me-auto h-5 w-5 shrink-0 text-slate-300" /></button><button type="button" data-testid="atc-middle-block-open" onClick={() => setPage('atc-middle-block')} className="home-access-card mt-3"><span className="home-access-icon"><svg aria-hidden="true" className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="2" width="12" height="20" rx="3" /><circle cx="12" cy="8" r="2" /><circle cx="12" cy="16" r="2" /></svg></span><span className="min-w-0"><b className="block text-base font-black text-slate-900">ATC – بلاک میانی</b></span><ChevronLeft className="me-auto h-5 w-5 shrink-0 text-slate-300" /></button></section>}
    {page === 'atc-middle-block' && <AtcMiddleBlock back={() => setPage('seer')} />}
    {page === 'siemens-cold-double' && <SiemensColdDouble back={() => setPage('seer')} />}
    {page === 'food' && <FoodPlan back={() => setPage('seer')} />}
    {page === 'brake' && <BrakePercentage back={() => setPage('seer')} />}
    {page === 'creator' && <section data-testid="creator-page"><Header title="سازنده" back={() => setPage('home')} logoSrc={remoteHomeLogoSrc} onLogoError={() => setRemoteHomeLogoSrc(null)} /><Card className="py-8"><div className="text-center"><img src="/images/creator-logo.png" alt="لوگوی سیربوک" className="mx-auto mb-5 h-24 w-24 rounded-[30px] object-cover shadow-xl shadow-blue-200" /></div><div data-testid="creator-guide" className="mx-auto mt-7 w-full max-w-xl space-y-5 break-words text-right text-sm leading-8 text-slate-700 sm:text-base">
  <p>همکار گرامی، سلام و احترام 🌱</p>
  <p>خوشحالم که از سیربوک استفاده می‌کنید. امیدوارم این برنامه در ثبت سرویس‌ها و تهیه گزارش کارکرد، همراه و کمک‌حال شما باشد.</p>
  <LocalDataWarning />
  <div>
    <h3 className="font-black text-[#112764]">۱. ثبت سرویس‌ها</h3>
    <p className="mt-2">پیشنهاد می‌شود اطلاعات هر سرویس را حتماً در <strong>دو نوبت</strong> ثبت کنید:</p>
    <ul className="mt-2 list-disc space-y-2 ps-5">
      <li><strong>نوبت اول، هنگام شروع سرویس:</strong> نام همکار، کد قطار رفت، تاریخ و ساعت شروع را ثبت کنید.</li>
      <li><strong>نوبت دوم، پس از پایان سرویس:</strong> از طریق گزینه «ویرایش»، اطلاعات قطار برگشت، تاریخ و ساعت پایان را تکمیل کنید.</li>
    </ul>
    <p className="mt-2">به این ترتیب، سوابق سرویس شما کامل‌تر و دقیق‌تر ثبت خواهد شد.</p>
  </div>
  <div>
    <h3 className="font-black text-[#112764]">۲. سرویس‌های رزرو</h3>
    <p className="mt-2">تیک قطار رفت یا برگشت را فعال کنید و کد قطار رزروشده را در قسمت توضیحات بنویسید.</p>
  </div>
  <div>
    <h3 className="font-black text-[#112764]">۳. ثبت مرخصی</h3>
    <p className="mt-2">از بخش «ثبت مرخصی» نوع و روزهای مرخصی را ثبت کنید. اطلاعات مرخصی به‌صورت خودکار در گزارش چاپی درج می‌شود.</p>
    <p className="mt-2">لطفاً مرخصی‌های خود را حتماً در سامانه پورتال راه‌آهن به نشانی pportal.rai.ir ثبت کنید.</p>
  </div>
  <div>
    <h3 className="font-black text-[#112764]">۴. تنظیمات چاپ</h3>
    <p className="mt-2">اگر آخرین سرویس هنوز به پایان نرسیده اما موعد تحویل گزارش است، می‌توانید گزینه «نمایش اعداد جمع‌بندی چاپ» را در بخش «تنظیمات چاپ» غیرفعال کنید و اطلاعات سرویس آخر را بعداً دستی روی برگه بنویسید.</p>
  </div>
  <div>
    <h3 className="font-black text-[#112764]">۵. ثبت سرویس‌های کشیک</h3>
    <p className="mt-2">امکان ثبت و نگهداری سوابق سرویس‌های کشیک نیز به سیربوک اضافه شده است.</p>
  </div>
  <div>
    <h3 className="font-black text-[#112764]">۶. پایش سرویس‌ها</h3>
    <p className="mt-2">در این بخش می‌توانید کارکرد ماه‌های مختلف را مقایسه و آمار سرویس‌ها را بررسی کنید؛ از جمله:</p>
    <ul className="mt-2 list-disc space-y-1 ps-5">
      <li>تعداد و ساعات سرویس‌ها</li>
      <li>سرویس‌های انجام‌شده در مناسبت‌ها و تعطیلات</li>
      <li>سرویس‌های پنجشنبه و جمعه</li>
      <li>ساعت حضور و استراحت شبانه</li>
      <li>طولانی‌ترین سرویس‌ها و فاصله بین سرویس‌ها</li>
      <li>آمار مسافری، کشیک، مرخصی، غذا، ساعات کار و زیر استراحت</li>
    </ul>
  </div>
  <div>
    <h3 className="font-black text-[#112764]">۷. گزارش سیرهای انجام‌شده</h3>
    <p className="mt-2">در این بخش می‌توانید گزارش سیرهای انجام‌شده را مشاهده و بررسی کنید.</p>
  </div>
  <hr className="border-slate-200" />
  <div className="rounded-2xl border border-amber-300 bg-gradient-to-l from-amber-100 via-yellow-50 to-white p-4 text-amber-950 shadow-[0_0_18px_rgba(217,160,40,0.28)]"><p className="font-bold leading-8">از تمام همکارانی که با پیشنهادها، راهنمایی‌ها، همراهی و تشویق‌های خود در ساخت و پیشرفت سیربوک سهیم بوده‌اند، صمیمانه سپاسگزارم. ❤️</p></div>
  <p>امیدوارم سیربوک کار ثبت و نگهداری سوابق سرویس را برای شما آسان‌تر کند.</p>
  <p>با آرزوی سلامتی و سیر ایمن برای همه همکاران عزیز 🌱</p>
  <p className="text-sm leading-8 text-slate-700">سجاد رجبی<br />لکوموتیوران سمنان</p>
  <div className="flex items-center justify-center gap-2" aria-label="راه‌های ارتباطی"><a data-testid="creator-eitaa" href="https://eitaa.com/sajadrajabi67" target="_blank" rel="noopener noreferrer" aria-label="ایتا" className="grid h-12 w-12 place-items-center rounded-xl transition hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"><img src="/images/eitaa-icon.png" alt="" className="h-9 w-9 object-contain" /></a><a data-testid="creator-cafebazaar" href="https://cafebazaar.ir/developer/258084786053" target="_blank" rel="noopener noreferrer" aria-label="دیگر برنامه‌های من" className="flex h-9 flex-row items-center justify-center gap-2 rounded-xl border border-emerald-700 bg-[#16864A] px-2 text-center text-white transition hover:bg-[#137640] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"><img src="https://cafebazaar.ir/images/home/hero-bazaar.png" alt="لوگوی بازار" className="h-8 w-8 shrink-0 rounded-lg object-contain" /><span className="whitespace-nowrap text-xs font-bold">دیگر برنامه‌های من</span></a></div>
</div><p data-testid="app-version" className="mt-6 text-center text-sm font-black text-blue-800">ویرایش برنامه: ۱.۱.۰</p></Card></section>}
  </div><BottomNavigation page={page} goHome={() => setPage('home')} goServices={() => { setMonthAction('list'); setPage('months'); }} goAssistant={() => setPage('seer')} />{notice && <NoticeToast notice={notice} />}
  {(modal === 'month' || modal === 'rename') && <Modal title={modal === 'month' ? 'ایجاد ماه کارکرد' : 'ویرایش نام ماه کارکرد'} close={() => { setModal(null); setActiveMonth(null); }}><p className="mb-3 text-xs leading-6 text-slate-500">نام دلخواه ماه کارکرد را وارد کنید.</p><Label>نام ماه کارکرد</Label><input data-testid="month-name" autoFocus value={monthName} onChange={(event) => setMonthName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); saveMonth(); } }} className="input mt-1" placeholder="مثلاً شهریور تا مهر" /><div className="mt-3 flex flex-wrap gap-2"><Button testId="save-month" className="min-w-0 flex-1" onClick={saveMonth}>{modal === 'rename' ? 'ذخیره تغییرات' : 'ثبت ماه'}</Button><Button kind="soft" onClick={() => { setModal(null); setActiveMonth(null); }}>انصراف</Button></div></Modal>}
  {modal === 'delete-month' && activeMonth && <Modal title="حذف ماه" close={() => { setModal(null); setActiveMonth(null); }}><p className="text-sm leading-7">{store.services.some((item) => item.monthId === activeMonth.id) ? 'این ماه دارای سرویس‌های ثبت‌شده است. با حذف ماه، تمام سرویس‌های مربوط به آن نیز حذف خواهند شد. آیا مطمئن هستید؟' : 'آیا مطمئن هستید که می‌خواهید این ماه را حذف کنید؟'}</p><div className="mt-5 flex flex-wrap gap-2"><Button testId="confirm-month-delete" kind="danger" className="min-w-0 flex-1 inline-flex items-center justify-center gap-1.5" onClick={() => { updateStore((current) => ({ months: current.months.filter((item) => item.id !== activeMonth.id), services: current.services.filter((item) => item.monthId !== activeMonth.id), leaves: current.leaves.filter((item) => item.monthId !== activeMonth.id) })); setModal(null); setActiveMonth(null); setNotice('ماه و سرویس‌های مربوط به آن حذف شدند.'); }}><span className="shrink-0"><Trash2Icon /></span> {store.services.some((item) => item.monthId === activeMonth.id) ? 'بله، ماه و سرویس‌ها حذف شوند' : 'بله، حذف شود'}</Button><Button kind="soft" onClick={() => { setModal(null); setActiveMonth(null); }}>انصراف</Button></div></Modal>}
  {modal === 'confirm-delete' && pendingDeletion && <Modal title={pendingDeletion.kind === 'leave' ? 'حذف مرخصی' : pendingDeletion.field === 'fullName' ? 'حذف نام و نام خانوادگی' : 'حذف کد انحصاری'} close={() => { setModal(null); setPendingDeletion(null); }}><p className="text-sm leading-7">{pendingDeletion.kind === 'leave' ? 'آیا مطمئن هستید که می‌خواهید این روز مرخصی را حذف کنید؟' : pendingDeletion.field === 'fullName' ? 'آیا مطمئن هستید که می‌خواهید نام و نام خانوادگی ذخیره‌شده را حذف کنید؟' : 'آیا مطمئن هستید که می‌خواهید کد انحصاری ذخیره‌شده را حذف کنید؟'}</p><div className="mt-5 flex flex-wrap gap-2"><Button testId="confirm-delete" kind="danger" className="min-w-0 flex-1 inline-flex items-center justify-center gap-1.5" onClick={confirmPendingDeletion}><span className="shrink-0"><Trash2Icon /></span> حذف</Button><Button testId="cancel-delete" kind="soft" onClick={() => { setModal(null); setPendingDeletion(null); }}>انصراف</Button></div></Modal>}
  {modal === 'delete-service' && serviceToDelete && <Modal title="حذف سرویس" close={() => { setModal(null); setServiceToDelete(null); }}><p className="text-sm leading-7">آیا مطمئن هستید که می‌خواهید سرویس شماره {toFa(serviceToDelete.number)} را حذف کنید؟ پس از حذف، زیر استراحت سرویس‌های وابسته دوباره محاسبه می‌شود.</p><div className="mt-5 flex flex-wrap gap-2"><Button testId="confirm-service-delete" kind="danger" className="min-w-0 flex-1 inline-flex items-center justify-center gap-1.5" onClick={confirmServiceDelete}><span className="shrink-0"><Trash2Icon /></span> بله، حذف شود</Button><Button kind="soft" onClick={() => { setModal(null); setServiceToDelete(null); }}>انصراف</Button></div></Modal>}
  {modal === 'date' && <DatePicker initial={form[dateTarget]} choose={chooseDate} close={() => setModal(null)} />}{modal === 'leave-date' && <DatePicker initial={leaveDate} choose={(value) => { setLeaveDate(value); setModal(null); }} close={() => setModal(null)} />}{modal === 'report-date' && <DatePicker initial={reportInfo[reportDateTarget]} choose={chooseReportDate} close={() => setModal(null)} />}{modal === 'time' && <TimePicker initial={form[timeTarget]} allowLong={timeTarget === 'workDuration'} choose={(value) => { if (timeTarget === 'workDuration') setForm((current) => ({ ...current, workDuration: value, manual: true })); else setServiceField(timeTarget, value); setModal(null); focusNextServiceField(timeTarget === 'startTime' ? (form.kind === 'duty' ? 'duty-start-time' : 'start-time') : timeTarget === 'endTime' ? (form.kind === 'duty' ? 'duty-end-time' : 'end-time') : 'work-time'); }} onInvalid={() => setNotice('زمان وارد شده صحیح نیست، لطفاً مجدداً بررسی کنید.', 'error')} close={() => setModal(null)} />}
  {modal === 'print-settings' && <Modal title="تنظیمات صفحه چاپ" close={() => setModal(null)}><p className="mb-3 text-sm leading-7 text-slate-500">ستون‌هایی را انتخاب کنید که باید در PDF، اکسل و تصویر گزارش نمایش داده شوند.</p><div className="mb-4 grid grid-cols-2 gap-2"><Button testId="select-all-print-columns" kind="soft" onClick={() => setPrintColumns(DEFAULT_PRINT_COLUMNS)}>انتخاب همه</Button><Button testId="clear-print-columns" kind="soft" onClick={() => setPrintColumns([])}>حذف انتخاب همه</Button></div><div className="space-y-2">{PRINT_COLUMNS.map((column) => { const checked = printColumns.includes(column.key); return <label key={column.key} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border px-3 py-2.5 transition ${checked ? 'border-blue-200 bg-blue-50 text-blue-950' : 'border-slate-200 bg-white text-slate-600'}`}><input data-testid={`print-column-${column.key}`} type="checkbox" checked={checked} onChange={() => setPrintColumns((current) => current.includes(column.key) ? current.filter((key) => key !== column.key) : [...current, column.key])} /><span className="font-bold">{column.label}</span></label>; })}</div><label className="mt-4 flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border border-blue-200 bg-blue-50 px-3 py-2.5"><input data-testid="manual-print-summary" type="checkbox" checked={manualPrintSummary} onChange={(event) => { const enabled = event.target.checked; try { localStorage.setItem(SHOW_PRINT_SUMMARY_KEY, String(enabled)); setManualPrintSummary(enabled); } catch { setNotice('ذخیره تنظیمات چاپ ممکن نشد.', 'error'); } }} /><span className="font-bold">نمایش اعداد در کادر پایین</span></label><Button testId="close-print-settings" className="mt-5 w-full" onClick={() => { setModal(null); setNotice('تنظیمات صفحه چاپ ذخیره شد.', 'success'); }}>ذخیره تنظیمات</Button></Modal>}
  {modal === 'restore-choice' && pendingBackup && <Modal title="فراخوانی اطلاعات پشتیبان" close={() => { setModal(null); setPendingBackup(null); }}><div className="rounded-2xl bg-blue-50 p-4"><p className="font-black text-blue-950">فایل معتبر است و آماده فراخوانی است.</p><p className="mt-2 text-sm leading-7 text-blue-800">این فایل شامل {toFa(pendingBackup.months.length)} ماه و {toFa(pendingBackup.months.reduce((sum, entry) => sum + entry.services.length, 0))} سرویس است.</p></div><div className="mt-4 space-y-2"><Button testId="restore-merge" className="w-full" onClick={() => restoreBackup('merge')}>افزودن اطلاعات جدید</Button><Button testId="restore-cancel" kind="soft" className="w-full" onClick={() => { setModal(null); setPendingBackup(null); }}>انصراف</Button></div></Modal>}
  {page === 'home' && showReleaseNotes && <div data-testid="release-notes-modal" dir="rtl" className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"><div role="dialog" aria-modal="true" aria-labelledby="release-notes-title" className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-[28px] border border-slate-200 bg-white p-5 shadow-2xl"><div className="mb-4 flex items-center justify-center gap-2"><Sparkles className="h-6 w-6 text-slate-500" /><h2 id="release-notes-title" className="text-center text-lg font-black text-slate-800">تغییرات نسخه جدید سیربوک</h2></div><div className="space-y-1.5 text-sm font-bold leading-7 text-slate-700"><p className="rounded-xl bg-slate-50 px-3 py-2">🎨 رابط کاربری جدید</p><p className="rounded-xl bg-slate-50 px-3 py-2">🕒 اضافه شدن ثبت کشیک</p><p className="rounded-xl bg-slate-50 px-3 py-2">🛠️ رفع باگ‌های گزارش‌شده</p><p className="rounded-xl bg-slate-50 px-3 py-2">⏱️ محاسبه زیر استراحت ماه قبل</p><p className="rounded-xl bg-slate-50 px-3 py-2">🚆 پایش سرویس‌ها</p><p className="rounded-xl bg-slate-50 px-3 py-2">🔄 مبدل WRS</p><p className="rounded-xl bg-slate-50 px-3 py-2">📱 طراحی ویجت</p><p className="rounded-xl bg-slate-50 px-3 py-2">🚂 اضافه شدن شماره دیزل</p></div><button type="button" data-testid="release-notes-acknowledge" onClick={() => { try { localStorage.setItem('seyrbook-release-notes-seen', '1.1.0'); } catch { /* Keep the dialog dismissible if storage is unavailable. */ } setShowReleaseNotes(false); }} className="mt-5 min-h-12 w-full rounded-2xl bg-slate-200 px-4 py-3 font-black text-slate-800 transition hover:bg-slate-300 active:scale-[.99]">متوجه شدم</button></div></div>}
  {savedFileInfo && <Modal title="" close={closeSavedFileDialog} hideClose><div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-center"><CheckCircle2 className="mx-auto mb-2 h-10 w-10 animate-pulse text-emerald-600" /><p className="text-lg font-black text-emerald-900">فایل با موفقیت ذخیره شد</p><p className="mt-3 break-all text-base font-black leading-7 text-emerald-900">نام فایل: {savedFileInfo.fileName}</p><p className="mt-2 text-sm font-bold leading-7 text-emerald-800">محل ذخیره: Download/سیربوک</p></div><div className="mt-4 flex gap-2"><Button className="min-w-0 flex-1" onClick={openSavedOutputFile}><FileText className="inline h-4 w-4" /> باز کردن فایل</Button><Button kind="soft" className="min-w-0 flex-1" onClick={closeSavedFileDialog}>بستن</Button></div></Modal>}
  </main>;
}
function PayeshPage({ store, back, logoSrc, onLogoError }: { store: Store; back: () => void; logoSrc: string | null; onLogoError: () => void }) {
  const orderedMonths = sortMonthsNewestFirst(store.months);
  const [selectedMonthId, setSelectedMonthId] = useState(orderedMonths[0]?.id || '');
  const [expandedSections, setExpandedSections] = useState({ sleep: false, weekdays: false, events: false, longest: false, gaps: false });
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const activeMonth = orderedMonths.find((month) => month.id === selectedMonthId) || orderedMonths[0];
  // زیر استراحت در خود صفحه پایش دوباره از زمان‌های واقعی همه ماه‌ها محاسبه می‌شود.
  const recalculatedAllServices = orderAndRecalculate(store.services);
  const services = recalculatedAllServices.filter((item) => item.monthId === activeMonth?.id).sort(compareServices);
  const leaves = store.leaves.filter((item) => item.monthId === activeMonth?.id);
  const dayNumber = (date: string) => { const p = parseJalaliDate(date); return p ? jalaliDayNumber(p.year, p.month, p.day) : null; };
  const stats = getStats(services, leaves);
  const calendarMonthKey = (date: string) => {
    const parsed = parseJalaliDate(date);
    return parsed ? parsed.year * 12 + parsed.month - 1 : null;
  };
  // مقایسه بر اساس ماه‌های کارکرد ثبت‌شده است: ماه انتخابی در برابر ماه کارکرد قبلی.
  const activeMonthIndex = orderedMonths.findIndex((month) => month.id === activeMonth?.id);
  const previousWorkMonth = activeMonthIndex >= 0 ? orderedMonths[activeMonthIndex + 1] || null : null;
  const compareCurrentStats = activeMonth ? getStats(
    recalculatedAllServices.filter((service) => service.monthId === activeMonth.id),
    store.leaves.filter((leave) => leave.monthId === activeMonth.id)
  ) : null;
  const comparePreviousStats = previousWorkMonth ? getStats(
    recalculatedAllServices.filter((service) => service.monthId === previousWorkMonth.id),
    store.leaves.filter((leave) => leave.monthId === previousWorkMonth.id)
  ) : null;
  const dateFromDayNumber = (value: number) => {
    let low = 1200, high = 1600;
    while (low < high) { const mid = Math.floor((low + high + 1) / 2); if (jalaliDayNumber(mid, 1, 1) <= value) low = mid; else high = mid - 1; }
    const year = low; let month = 1;
    while (month < 12 && jalaliDayNumber(year, month + 1, 1) <= value) month += 1;
    const day = value - jalaliDayNumber(year, month, 1) + 1;
    return toFa(`${year}/${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}`);
  };
  const weekdayNames = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];
  const anchor = jalaliDayNumber(1405, 1, 1);
  const weekday = (n: number) => weekdayNames[((6 + n - anchor) % 7 + 7) % 7];
  const durationOf = (service: Service) => {
    const start = absoluteMinutes(service.startDate, service.startTime);
    const end = absoluteMinutes(service.endDate, service.endTime);
    return start !== null && end !== null && end >= start ? { start, end, duration: end - start } : null;
  };
  const overlap = (start: number, end: number, from: number, to: number) => Math.max(0, Math.min(end, to) - Math.max(start, from));
  const serviceDayRows = useMemo(() => {
    const rows: Array<{ date: string; day: number; service: Service; minutes: number }> = [];
    services.forEach((service) => {
      const interval = durationOf(service); if (!interval) return;
      const first = Math.floor(interval.start / 1440), last = Math.floor(Math.max(interval.start, interval.end - 1) / 1440);
      for (let day = first; day <= last; day += 1) rows.push({ date: dateFromDayNumber(day), day, service, minutes: overlap(interval.start, interval.end, day * 1440, (day + 1) * 1440) });
    });
    return rows;
  }, [services]);
  const nightRows = useMemo(() => services.map((service) => {
    const interval = durationOf(service); if (!interval) return null;
    const first = Math.floor(interval.start / 1440), last = Math.floor(Math.max(interval.start, interval.end - 1) / 1440);
    const details: Array<{ date: string; minutes: number; start: number; end: number }> = [];
    // تاریخ هر بخش بر اساس روز واقعی شروع حضور محاسبه می‌شود، نه تاریخ شروع بازه خواب.
    for (let day = first - 1; day <= last; day += 1) {
      const windowStart = day * 1440 + 22 * 60;
      const windowEnd = day * 1440 + 30 * 60;
      const start = Math.max(interval.start, windowStart);
      const end = Math.min(interval.end, windowEnd);
      const minutes = Math.max(0, end - start);
      if (minutes > 0) details.push({ date: dateFromDayNumber(Math.floor(start / 1440)), minutes, start, end });
    }
    const minutes = details.reduce((sum, item) => sum + item.minutes, 0);
    return minutes > 0 ? { service, minutes, interval, details } : null;
  }).filter((item): item is { service: Service; minutes: number; interval: { start: number; end: number; duration: number }; details: Array<{ date: string; minutes: number; start: number; end: number }> } => !!item).sort((a, b) => a.service.number - b.service.number), [services]);
  const dayRows = useMemo(() => serviceDayRows.filter((row) => weekday(row.day) === 'پنجشنبه' || weekday(row.day) === 'جمعه').sort((a, b) => a.day - b.day || a.service.number - b.service.number), [serviceDayRows]);
  const events: Record<number, Array<{ date: string; name: string; description?: string }>> = {
    1405: [
      {date:'1405/01/01',name:'تحویل سال و عید نوروز'},{date:'1405/01/02',name:'عید نوروز'},{date:'1405/01/03',name:'عید نوروز'},{date:'1405/01/04',name:'عید نوروز'},{date:'1405/01/13',name:'سیزده‌بدر'},{date:'1405/03/06',name:'عید قربان'},{date:'1405/03/14',name:'عید غدیر خم'},{date:'1405/04/04',name:'تاسوعای حسینی'},{date:'1405/04/05',name:'عاشورای حسینی'},{date:'1405/05/23',name:'اربعین حسینی'},{date:'1405/06/02',name:'رحلت پیامبر (ص) و شهادت امام حسن (ع)'},{date:'1405/06/03',name:'شهادت امام رضا (ع)'},{date:'1405/06/08',name:'ولادت پیامبر (ص) و امام جعفر صادق (ع)'},{date:'1405/09/09',name:'روز مادر و ولادت حضرت فاطمه (س)'},{date:'1405/10/02',name:'روز پدر و ولادت امام علی (ع)'},{date:'1405/10/16',name:'عید مبعث'},{date:'1405/10/22',name:'ولادت امام حسین (ع)'},{date:'1405/10/23',name:'ولادت حضرت ابوالفضل (ع)'},{date:'1405/11/04',name:'ولادت امام زمان (عج)؛ نیمه شعبان'},{date:'1405/12/06',name:'شب قدر اول',description:'تاریخ این مناسبت بر اساس تقویم قمری ثبت شده است و به‌دلیل وابستگی به رؤیت هلال ماه، احتمال اختلاف در تاریخ وجود دارد.'},{date:'1405/12/08',name:'شب قدر دوم',description:'تاریخ این مناسبت بر اساس تقویم قمری ثبت شده است و به‌دلیل وابستگی به رؤیت هلال ماه، احتمال اختلاف در تاریخ وجود دارد.'},{date:'1405/12/10',name:'شب قدر سوم',description:'تاریخ این مناسبت بر اساس تقویم قمری ثبت شده است و به‌دلیل وابستگی به رؤیت هلال ماه، احتمال اختلاف در تاریخ وجود دارد.'},{date:'1405/12/19',name:'عید فطر',description:'تاریخ این مناسبت بر اساس تقویم قمری ثبت شده است و به‌دلیل وابستگی به رؤیت هلال ماه، احتمال اختلاف در تاریخ وجود دارد.'},{date:'1405/12/20',name:'روز دوم عید فطر',description:'تاریخ این مناسبت بر اساس تقویم قمری ثبت شده است و به‌دلیل وابستگی به رؤیت هلال ماه، احتمال اختلاف در تاریخ وجود دارد.'},
    ],
    1406: [
      {date:'1406/01/01',name:'عید نوروز'},{date:'1406/01/02',name:'عید نوروز'},{date:'1406/01/03',name:'عید نوروز'},{date:'1406/01/04',name:'عید نوروز'},{date:'1406/01/13',name:'سیزده‌بدر'},{date:'1406/02/27',name:'عید قربان'},{date:'1406/03/04',name:'عید غدیر خم'},{date:'1406/03/24',name:'تاسوعای حسینی'},{date:'1406/03/25',name:'عاشورای حسینی'},{date:'1406/05/03',name:'اربعین حسینی'},{date:'1406/05/11',name:'رحلت پیامبر (ص) و شهادت امام حسن (ع)'},{date:'1406/05/12',name:'شهادت امام رضا (ع)'},{date:'1406/08/28',name:'روز مادر و ولادت حضرت فاطمه (س)'},{date:'1406/08/21',name:'روز پدر و ولادت امام علی (ع)'},
    ]
  };
  const eventRows = useMemo(() => {
    const years = [1405, 1406];
    const datedEvents = years.flatMap((year) => (events[year] || []).flatMap((event) => {
      const day = dayNumber(event.date); if (day === null) return [];
      const matched = serviceDayRows.filter((row) => row.day === day);
      return matched.map((row) => ({ ...row, event: event.name, description: event.description }));
    }));
    const newYearMoment = absoluteMinutes('1405/12/29', '23:45');
    const newYearDay = dayNumber('1405/12/29');
    const newYearRows = newYearMoment === null || newYearDay === null ? [] : services.flatMap((service) => {
      const interval = durationOf(service);
      return interval && interval.start <= newYearMoment && newYearMoment < interval.end
        ? [{ date: '1405/12/29', day: newYearDay, service, minutes: 0, event: 'تحویل سال', description: 'لحظه تحویل سال ساعت ۲۳:۴۵ روز ۲۹ اسفند سر کار بودید' }]
        : [];
    });
    return [...datedEvents, ...newYearRows].sort((a, b) => a.day - b.day || a.service.number - b.service.number);
  }, [activeMonth, services, leaves, serviceDayRows]);
  const longest = useMemo(() => services.map((service) => ({ service, interval: durationOf(service) })).filter((item): item is {service: Service; interval: {start:number;end:number;duration:number}} => !!item.interval).sort((a,b) => b.interval.duration-a.interval.duration).slice(0,5).sort((a,b) => a.service.number-b.service.number), [services]);
  const gaps = useMemo(() => {
    const all = orderAndRecalculate(store.services).sort(compareServices);
    return services.map((service) => {
      const currentInterval = durationOf(service);
      const position = all.findIndex((item) => item.id === service.id);
      const previous = position > 0 ? all[position - 1] : null;
      const previousInterval = previous ? durationOf(previous) : null;
      if (!previous || !previousInterval || !currentInterval || currentInterval.start < previousInterval.end) return null;
      return { previous, service, minutes: currentInterval.start - previousInterval.end };
    }).filter((item): item is {previous: Service;service: Service;minutes: number} => !!item).sort((a,b) => a.service.number-b.service.number);
  }, [services, store.services]);
  const fmt = (minutes: number) => toFa(Math.floor(minutes / 60) + ' ساعت و ' + (minutes % 60) + ' دقیقه');
  const clockFromAbsoluteMinute = (value: number) => {
    const minuteOfDay = (value % 1440 + 1440) % 1440;
    return toFa(String(Math.floor(minuteOfDay / 60)).padStart(2, '0') + ':' + String(minuteOfDay % 60).padStart(2, '0'));
  };
  const dateTimeFromAbsoluteMinute = (value: number) => dateFromDayNumber(Math.floor(value / 1440)) + ' ساعت ' + clockFromAbsoluteMinute(value);
  const eventGroups = useMemo(() => {
    const groups = new Map<string, typeof eventRows>();
    eventRows.forEach((row) => groups.set(row.event, [...(groups.get(row.event) || []), row]));
    return [...groups.entries()];
  }, [eventRows]);
  const weekdayGroups = useMemo(() => {
    const groups = new Map<string, typeof dayRows>();
    dayRows.forEach((row) => { const key = `${row.date}|${weekday(row.day)}`; groups.set(key, [...(groups.get(key) || []), row]); });
    return [...groups.entries()];
  }, [dayRows]);
  const sectionTitle = (title: string, subtitle?: string) => <div className="mb-3"><h2 className="text-lg font-extrabold text-[#112764]">{title}</h2>{subtitle && <p className="mt-1 whitespace-pre-line text-xs leading-6 text-slate-500">{subtitle}</p>}</div>;
  const accordionHeading = (title: string, subtitle: string, section: keyof typeof expandedSections) => <button type="button" aria-expanded={expandedSections[section]} onClick={() => setExpandedSections((current) => ({ ...current, [section]: !current[section] }))} className="flex w-full items-center justify-between gap-3 rounded-xl text-right"><span className="min-w-0 flex-1">{sectionTitle(title, subtitle)}</span><span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border-2 transition ${expandedSections[section] ? 'rotate-180 border-[#c18e20] bg-[#c18e20]/10 text-[#c18e20]' : 'border-[#c18e20]/50 bg-white text-[#c18e20] shadow-sm'}`}><ChevronDown className="h-5 w-5" /></span></button>;
  const serviceBadge = (service: Service) => <span className="inline-flex max-w-full items-center rounded-xl border border-[#d2a33b] bg-[#d2a33b]/15 px-3 py-1.5 text-sm font-extrabold text-[#805b12]">سرویس {toFa(service.number)} · {service.kind === 'duty' ? 'کشیک' : 'مسافری'}</span>;
  const serviceLine = (row: {service: Service; date?: string; minutes?: number; event?: string; description?: string}) => <div key={row.service.id + (row.date || '') + (row.event || '')} className="rounded-xl bg-slate-50 p-3"><div className="flex items-center">{serviceBadge(row.service)}</div>{row.date && <p className="mt-2 text-xs font-black text-[#112764]">تاریخ واقعی حضور: {toFa(row.date)}</p>}<p className="mt-2 text-xs leading-6 text-slate-600">شروع: {toFa(row.service.startDate)} ساعت {row.service.startTime} · پایان: {toFa(row.service.endDate)} ساعت {row.service.endTime}</p>{row.minutes !== undefined && row.minutes > 0 && <p className="mt-2 text-xs font-black text-[#112764]">مدت حضور در این تاریخ: {fmt(row.minutes)}</p>}{row.description && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs leading-6 text-amber-800">{row.description}</p>}</div>;
  return <section data-testid="payesh-page" className="space-y-4">
    <Header title="پایش" back={back} logoSrc={logoSrc} onLogoError={onLogoError} />
    <Card className="p-3"><label className="mb-2 block text-xs font-bold text-slate-500">انتخاب ماه کارکرد</label><button type="button" data-testid="payesh-month-select" onClick={() => setMonthPickerOpen(true)} className="input flex w-full items-center justify-between text-right"><span className={activeMonth ? 'font-extrabold text-slate-800' : 'text-slate-400'}>{activeMonth?.name || 'انتخاب ماه کارکرد'}</span><ChevronDown className="h-5 w-5 shrink-0 text-[#c18e20]" /></button></Card>
    {monthPickerOpen && <Modal title="انتخاب ماه کارکرد" close={() => setMonthPickerOpen(false)}><div className="grid grid-cols-1 gap-2">{orderedMonths.map((month) => <button key={month.id} type="button" data-testid={`payesh-month-option-${month.id}`} onClick={() => { setSelectedMonthId(month.id); setMonthPickerOpen(false); }} className={`min-h-12 rounded-2xl border px-4 text-right font-bold transition ${activeMonth?.id === month.id ? 'border-[#c18e20] bg-[#c18e20]/10 text-[#112764]' : 'border-blue-100 bg-blue-50 text-blue-900 hover:bg-blue-100'}`}>{month.name}{activeMonth?.id === month.id && <Check className="float-left h-5 w-5 text-[#c18e20]" />}</button>)}</div></Modal>}
    {!activeMonth ? <Card className="py-10 text-center text-sm font-bold text-slate-500">هنوز ماه کارکردی ثبت نشده است.</Card> : <>
      <div className="grid grid-cols-6 gap-3">
        {[
          ['مسافری',toFa(stats.passengerCount),'col-span-2'],['کشیک',toFa(stats.dutyCount),'col-span-2'],['مرخصی',toFa(stats.leaveCount),'col-span-2'],['مجموع ساعت کار',stats.work,'col-span-3'],['زیر استراحت',stats.rest,'col-span-3']
        ].map(([label,value,span])=><Card key={label} className={`p-3 ${span}`}><p className="text-xs font-bold text-slate-500">{label}</p><p className="mt-2 text-lg font-black text-[#112764]">{value}</p></Card>)}
      </div>
      <Card className="p-4">{sectionTitle('مقایسه با ماه قبل', 'ماه A: ماه کارکرد انتخاب‌شده · ماه B: ماه کارکرد قبلی ثبت‌شده.')} {compareCurrentStats && comparePreviousStats ? <div className="space-y-3"><div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 border-b border-slate-100 pb-2 text-center text-xs font-bold"><span className="text-[#112764]">ماه A</span><span className="text-slate-600">شاخص</span><span className="text-[#c18e20]">ماه B</span></div>{[['مسافری',compareCurrentStats.passengerCount,comparePreviousStats.passengerCount],['کشیک',compareCurrentStats.dutyCount,comparePreviousStats.dutyCount],['مرخصی',compareCurrentStats.leaveCount,comparePreviousStats.leaveCount],['ساعت کار',compareCurrentStats.work,comparePreviousStats.work],['زیر استراحت',compareCurrentStats.rest,comparePreviousStats.rest]].map(([label,current,previous])=>{const currentValue=typeof current==='number'?current:parseDuration(String(current));const previousValue=typeof previous==='number'?previous:parseDuration(String(previous));const maxValue=Math.max(1,currentValue,previousValue);return <div key={String(label)} className="space-y-1.5"><div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 text-center text-sm"><b className="text-[#112764]">{typeof current==='number'?toFa(current):current}</b><span className="text-center font-bold text-slate-600">{label}</span><b className="text-[#c18e20]">{typeof previous==='number'?toFa(previous):previous}</b></div><div className="grid grid-cols-2 gap-2"><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#112764]" style={{width:`${currentValue/maxValue*100}%`}} /></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#d2a33b]" style={{width:`${previousValue/maxValue*100}%`}} /></div></div></div>})}</div> : <p className="text-sm text-slate-400">برای مقایسه، باید ماه کارکرد قبلی نیز ثبت شده باشد.</p>}</Card>
      <Card className="p-4">{accordionHeading('ساعات حضور شبانه','بازه تشخیص: از ساعت ۲۲:۰۰ شب تا ۰۶:۰۰ صبح.\nهم‌پوشانی واقعی هر سرویس محاسبه شده است.','sleep')}<p className="mb-3 text-2xl font-black text-[#112764]">{fmt(nightRows.reduce((sum,row)=>sum+row.minutes,0))}</p>{expandedSections.sleep && (nightRows.length ? nightRows.map((row)=><div key={row.service.id} className="mb-2 rounded-xl bg-slate-50 p-3">{serviceBadge(row.service)}<p className="mt-2 text-xs leading-6 text-slate-600">شروع: {row.service.startDate} ساعت {row.service.startTime} · پایان: {row.service.endDate} ساعت {row.service.endTime}</p><p className="mt-1 text-xs font-black text-[#112764]">مجموع حضور در بازه خواب: {fmt(row.minutes)}</p><div className="mt-2 space-y-2">{row.details.map((detail,index)=><div key={row.service.id+'-'+index} className="rounded-lg border border-slate-200 bg-white p-2"><p className="text-xs font-black text-[#112764]">تاریخ حضور: {detail.date}</p><p className="mt-1 text-xs leading-6 text-slate-600">از {dateTimeFromAbsoluteMinute(detail.start)} تا {dateTimeFromAbsoluteMinute(detail.end)}</p><p className="text-xs font-bold text-slate-700">مدت حضور: {fmt(detail.minutes)}</p></div>)}</div></div>):<p className="text-sm text-slate-400">هم‌پوشانی با بازه خواب ثبت نشده است.</p>)}</Card>
      <Card className="p-4">{accordionHeading('پنجشنبه و جمعه','نمایش سرویس‌ها و مدت حضور جداگانه برای هر تاریخ.','weekdays')}<p className="mb-3 text-lg font-extrabold text-[#112764]">تعداد: {toFa(dayRows.length)} مورد</p> {expandedSections.weekdays && (weekdayGroups.length ? weekdayGroups.map(([key,rows])=><div key={key} className="mb-3"><div className="mb-2 w-fit max-w-full rounded-xl bg-[#112764]/10 px-3 py-2 text-sm font-black leading-6 text-[#112764]">{toFa(rows[0].date)} · {weekday(rows[0].day)} · تعداد سرویس: {toFa(rows.length)}</div><div className="space-y-2">{rows.map((row)=>serviceLine(row))}</div></div>):<p className="text-sm text-slate-400">سرویسی در پنجشنبه یا جمعه ثبت نشده است.</p>)}</Card>
      <Card className="p-4">{accordionHeading('مناسبت‌های خاص','فهرست مناسبت‌های داخلی برنامه؛ حضور هر سرویس در تاریخ مناسبت جداگانه نمایش داده می‌شود.','events')}<p className="mb-3 text-lg font-extrabold text-[#112764]">تعداد: {toFa(eventRows.length)} مورد</p>{expandedSections.events && (eventGroups.length ? eventGroups.map(([name,rows])=><div key={name} className="mb-3"><div className="mb-2 w-fit max-w-full rounded-xl bg-[#112764]/10 px-3 py-2 text-sm font-extrabold leading-6 text-[#112764]">{name}</div><div className="space-y-2">{rows.map((row)=>serviceLine(row))}</div></div>):<p className="text-sm text-slate-400">در تاریخ‌های مناسبتی این سال، سرویسی ثبت نشده است.</p>)}</Card>
      <Card className="p-4">{accordionHeading('طولانی‌ترین سرویس‌ها','پنج سرویس با بیشترین مدت واقعی از شروع تا پایان.','longest')} {expandedSections.longest && (longest.length ? longest.map(({service,interval})=><div key={service.id} className="mb-2 rounded-xl bg-slate-50 p-3">{serviceBadge(service)}<p className="mt-2 text-xs leading-6 text-slate-600">شروع: {service.startDate} ساعت {service.startTime} · پایان: {service.endDate} ساعت {service.endTime}</p><p className="mt-1 text-xs font-black text-[#112764]">مدت سرویس: {fmt(interval.duration)}</p></div>):<p className="text-sm text-slate-400">اطلاعات زمانی کامل برای رتبه‌بندی وجود ندارد.</p>)}</Card>
      <Card className="p-4">{accordionHeading('فاصله بین سرویس‌ها','فاصله از پایان سرویس قبلی تا شروع سرویس بعدی.','gaps')} {expandedSections.gaps && (gaps.length ? gaps.map((gap)=><div key={gap.service.id} className="mb-2 rounded-xl bg-slate-50 p-3"><div className="mb-2 flex flex-wrap items-center gap-2">{gap.previous.monthId !== gap.service.monthId && gap.service.number === 1 ? <span className="inline-flex max-w-full items-center rounded-xl border border-[#d2a33b] bg-[#d2a33b]/15 px-3 py-1.5 text-sm font-extrabold text-[#805b12]">سرویس ماه قبل · {gap.previous.kind === 'duty' ? 'کشیک' : 'مسافری'}</span> : serviceBadge(gap.previous)}<span className="text-slate-400">←</span>{serviceBadge(gap.service)}</div><p className="mt-2 text-xs leading-6 text-slate-600">پایان سرویس قبلی: {gap.previous.endDate} ساعت {gap.previous.endTime}</p><p className="text-xs leading-6 text-slate-600">شروع سرویس بعدی: {gap.service.startDate} ساعت {gap.service.startTime}</p><p className="mt-1 text-xs font-black text-[#112764]">فاصله واقعی: {fmt(gap.minutes)}</p><p className="mt-1 text-xs font-black text-[#112764]">زیر استراحت ثبت‌شده سرویس بعد: {gap.service.belowRest || '—'}</p></div>):<p className="text-sm text-slate-400">برای محاسبه فاصله، حداقل دو سرویس کامل لازم است.</p>)}</Card>
    </>}
  </section>;
}

function Trash2Icon() { return <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v5M14 11v5" /></svg>; }
function NoticeToast({ notice }: { notice: Notice }) { const appearance: Record<NoticeKind, { box: string; icon: React.ReactNode }> = { success: { box: 'border-emerald-200 bg-emerald-50 text-emerald-950', icon: <CheckCircle2 className="h-6 w-6 text-emerald-600" /> }, error: { box: 'border-red-200 bg-red-50 text-red-950', icon: <AlertTriangle className="h-6 w-6 text-red-600" /> }, warning: { box: 'border-amber-200 bg-amber-50 text-amber-950', icon: <AlertTriangle className="h-6 w-6 text-amber-600" /> }, info: { box: 'border-blue-200 bg-blue-50 text-blue-950', icon: <Info className="h-6 w-6 text-blue-600" /> } }; const style = appearance[notice.kind]; return <div className="pointer-events-none fixed inset-x-0 top-0 z-[70] flex justify-center px-4 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-8"><div data-testid="notice" role="status" className={`notice-toast flex flex-col items-center justify-center gap-3 rounded-xl border px-5 py-5 text-center text-sm font-bold shadow-2xl ${style.box}`}>{style.icon}<p className="w-full min-w-0 text-center leading-7">{notice.message}</p></div></div>; }
function PassengerWagonIcon() {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
    <rect x="1.5" y="3.5" width="17" height="11" rx="2" />
    <path d="M4 6.5h2.5v3H4zM8.75 6.5h2.5v3h-2.5zM13.5 6.5H16v3h-2.5zM3.5 14.5l-1 2M16.5 14.5l1 2" />
    <circle cx="5" cy="15.5" r="1.5" fill="currentColor" stroke="none" />
    <circle cx="15" cy="15.5" r="1.5" fill="currentColor" stroke="none" />
  </svg>;
}

function ServiceCard({ service, edit, remove }: { service: Service; edit: () => void; remove: () => void }) {
  const incomplete = isIncomplete(service);
  const tile = (label: string, value: string, icon: React.ReactNode, key: string) => <div key={key} className="min-w-0 rounded-xl bg-slate-50 p-3"><p className="flex items-center gap-1.5 text-xs text-slate-500"><span className="shrink-0 text-blue-700">{icon}</span><span className="truncate">{label}</span></p><p className="mt-1 break-words font-bold">{value || '—'}</p></div>;
  const routeInfo = (value: string, icon: React.ReactNode, key: string) => value ? <div key={key} data-testid={key} className="flex min-w-0 w-full flex-col items-center justify-center gap-1 rounded-lg bg-slate-50 px-1.5 py-2 text-center text-sm"><span className="flex shrink-0 justify-center text-blue-700">{icon}</span><span className="min-w-0 break-words text-center font-bold text-slate-800">{value}</span></div> : null;
  const belowRestTile = <div className="min-w-0 rounded-xl bg-blue-50 p-3"><p className="flex items-center gap-1.5 text-xs text-blue-700"><Clock3 className="h-4 w-4 shrink-0" /> زیر استراحت</p><p data-testid={`below-rest-${service.id}`} className="mt-1 font-black text-blue-950">{service.kind === 'duty' ? '۰۰:۰۰' : (service.belowRest || 'نامشخص')}</p></div>;
  return <div className="service-card relative z-0 rounded-3xl border border-blue-100 bg-white p-4 shadow-sm focus-within:z-20 sm:p-5">
    <div className="mb-4 flex items-center justify-between gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span data-testid={`service-number-${service.id}`} className="rounded-xl bg-[#112764] px-3 py-1.5 text-xs font-black text-white">شماره {toFa(service.number)}</span>
        <span data-testid={`service-kind-${service.id}`} className="rounded-xl bg-[#112764] px-3 py-1.5 text-xs font-black text-white">{service.kind === 'duty' ? 'کشیک' : 'مسافری'}</span>
        <span data-testid={`status-${service.id}`} className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold ${incomplete ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>{incomplete ? <AlertTriangle className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}{incomplete ? 'ناقص' : 'کامل'}</span>
      </div>
      <ActionMenu label={`گزینه‌های سرویس شماره ${toFa(service.number)}`} testId={`service-menu-${service.id}`}><MenuButton testId={`edit-${service.id}`} onClick={edit}><Pencil className="h-4 w-4" /> ویرایش</MenuButton><MenuButton testId={`delete-${service.id}`} danger onClick={remove}><Trash2Icon /> حذف</MenuButton></ActionMenu>
    </div>
    {service.kind === 'duty' ? <>
      <div className="grid grid-cols-3 gap-2 text-sm">
        {tile('نوع کشیک', service.dutyType, <Clock3 className="h-4 w-4" />, 'duty-type')}
        {tile('همکار', service.colleague, <UserRound className="h-4 w-4" />, 'colleague')}
        {tile('تعداد غذا', toFa(service.foodCount || 0), <Utensils className="h-4 w-4" />, 'food-count')}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
        {tile('تاریخ شروع', service.startDate, <CalendarDays className="h-4 w-4" />, 'start-date')}
        {tile('ساعت شروع', service.startTime, <Clock3 className="h-4 w-4" />, 'start-time')}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
        {tile('تاریخ پایان', service.endDate, <CalendarDays className="h-4 w-4" />, 'end-date')}
        {tile('ساعت پایان', service.endTime, <Clock3 className="h-4 w-4" />, 'end-time')}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
        {tile('مجموع ساعت کار', service.workDuration, <Clock3 className="h-4 w-4" />, 'work-duration')}
        {belowRestTile}
      </div>
    </> : <>
      <div className="grid grid-cols-1 gap-3 text-sm">
        {tile('همکار', service.colleague, <UserRound className="h-4 w-4" />, 'colleague')}
      </div>
      <div data-testid="outbound-route-info" className={`mt-3 grid ${service.startDiesel ? 'grid-cols-4' : 'grid-cols-3'} gap-2 text-sm`}>
        {routeInfo(service.startDate, <CalendarDays className="h-4 w-4" />, 'start-date')}
        {routeInfo(service.startTime, <Clock3 className="h-4 w-4" />, 'start-time')}
        {routeInfo(trainDisplay(service, 'start'), <PassengerWagonIcon />, 'start-train')}
        {routeInfo(service.startDiesel, <TrainFront className="h-4 w-4" />, 'start-diesel')}
      </div>
      <div data-testid="return-route-info" className={`mt-2 grid ${service.endDiesel ? 'grid-cols-4' : 'grid-cols-3'} gap-2 text-sm`}>
        {routeInfo(service.endDate, <CalendarDays className="h-4 w-4" />, 'end-date')}
        {routeInfo(service.endTime, <Clock3 className="h-4 w-4" />, 'end-time')}
        {routeInfo(trainDisplay(service, 'end'), <PassengerWagonIcon />, 'end-train')}
        {routeInfo(service.endDiesel, <TrainFront className="h-4 w-4" />, 'end-diesel')}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
        {tile('مجموع ساعت کار', service.workDuration, <Clock3 className="h-4 w-4" />, 'work-duration')}
        {belowRestTile}
      </div>
    </>}
    {service.notes && <div className="mt-3 rounded-xl border border-slate-100 p-3"><p className="text-xs text-slate-500">توضیحات</p><p className="mt-1 break-words text-sm font-bold leading-7">{service.notes}</p></div>}
  </div>;
}
// Shared statistics layout is used on every summary screen.
function Stats({ value, listLayout = false }: { value: ReturnType<typeof getStats>; listLayout?: boolean }) {
  const card = (label: string, display: string, icon: React.ReactNode, testId?: string, span = '') => <Card key={label} className={`min-w-0 p-3 ${span}`}><p className="flex items-center gap-1.5 text-xs text-slate-500"><span className={label === 'ناقص' && value.incomplete ? 'text-red-600' : 'text-blue-700'}>{icon}</span>{label}</p><p data-testid={testId} className={`mt-2 break-words font-black ${label === 'ناقص' && value.incomplete ? 'text-red-600' : ''}`}>{display}</p></Card>;
  if (listLayout) return <div className="grid grid-cols-6 gap-3">
    {card('تعداد مسافری', toFa(value.passengerCount), <FileText className="h-4 w-4" />, 'passenger-count', 'col-span-3')}
    {card('تعداد کشیک', toFa(value.dutyCount), <Clock3 className="h-4 w-4" />, 'duty-count', 'col-span-3')}
    {card('ناقص', toFa(value.incomplete), <AlertTriangle className="h-4 w-4" />, 'incomplete-count', 'col-span-2')}
    {card('مرخصی', toFa(value.leaveCount), <CalendarDays className="h-4 w-4" />, 'leave-count', 'col-span-2')}
    {card('تعداد غذا', toFa(value.foodCount), <Utensils className="h-4 w-4" />, 'food-count', 'col-span-2')}
    {card('مجموع ساعت کار', value.work, <Clock3 className="h-4 w-4" />, 'total-work', 'col-span-3')}
    {card('مجموع زیر استراحت', value.rest, <TimerReset className="h-4 w-4" />, 'total-below-rest', 'col-span-3')}
  </div>;
  const data = [['تعداد سرویس‌ها', toFa(value.count), <FileText className="h-4 w-4" />], ['سرویس‌های ناقص', toFa(value.incomplete), <AlertTriangle className="h-4 w-4" />], ['تعداد مرخصی', toFa(value.leaveCount), <CalendarDays className="h-4 w-4" />], ['تعداد غذا', toFa(value.foodCount), <Utensils className="h-4 w-4" />], ['مجموع زیر استراحت', value.rest, <TimerReset className="h-4 w-4" />], ['مجموع ساعت کار', value.work, <Clock3 className="h-4 w-4" />]] as const;
  return <div className="grid grid-cols-2 gap-3">{data.map(([label, display, icon]) => <Card key={label} className={`min-w-0 p-3 ${label === 'مجموع ساعت کار' ? 'col-span-2' : ''}`}><p className="flex items-center gap-1.5 text-xs text-slate-500"><span className={label === 'سرویس‌های ناقص' && value.incomplete ? 'text-red-600' : 'text-blue-700'}>{icon}</span>{label}</p><p data-testid={label === 'مجموع ساعت کار' ? 'total-work' : label === 'تعداد مرخصی' ? 'leave-count' : undefined} className={`mt-2 break-words font-black ${label === 'سرویس‌های ناقص' && value.incomplete ? 'text-red-600' : ''}`}>{display}</p></Card>)}</div>;
}
function DatePicker({ initial, choose, close }: { initial: string; choose: (value: string) => void; close: () => void }) { const initialDate = parseJalaliDate(initial) || todayJalali(); const [year, setYear] = useState(initialDate.year); const [month, setMonth] = useState(initialDate.month); const [day, setDay] = useState(initialDate.day); const length = jalaliMonthLength(year, month); const offset = jalaliMonthStartOffset(year, month); const selectedDay = Math.min(day, length); const value = toFa(`${year}/${String(month).padStart(2, '0')}/${String(selectedDay).padStart(2, '0')}`); const moveMonth = (change: number) => { let nextMonth = month + change; let nextYear = year; if (nextMonth < 1) { nextMonth = 12; nextYear -= 1; } if (nextMonth > 12) { nextMonth = 1; nextYear += 1; } setMonth(nextMonth); setYear(nextYear); setDay((current) => Math.min(current, jalaliMonthLength(nextYear, nextMonth))); }; return <Modal title="انتخاب تاریخ شمسی" close={close}><div className="mb-3 rounded-2xl bg-blue-50 px-3 py-2 text-center"><p className="text-xs font-bold text-blue-600">تاریخ انتخاب‌شده</p><p data-testid="selected-date" className="mt-0.5 text-base font-black text-blue-950">{value}</p></div><div className="mb-3 grid grid-cols-[38px_minmax(0,1fr)_38px] items-center gap-2"><button type="button" data-testid="next-month" onClick={() => moveMonth(1)} className="grid h-9 w-9 place-items-center rounded-xl bg-slate-100"><ChevronRight className="h-4 w-4" /></button><b className="min-w-0 text-center text-sm">{MONTH_NAMES[month - 1]} {toFa(year)}</b><button type="button" data-testid="previous-month" onClick={() => moveMonth(-1)} className="grid h-9 w-9 place-items-center rounded-xl bg-slate-100"><ChevronLeft className="h-4 w-4" /></button></div><div className="calendar-grid grid grid-cols-7 gap-1">{['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'].map((name, index) => <span key={name} className={`pb-1 text-center text-xs font-black ${index === 6 ? 'text-red-500' : 'text-slate-400'}`}>{name}</span>)}{Array.from({ length: offset }, (_, index) => <span key={`empty-${index}`} />)}{Array.from({ length }, (_, index) => index + 1).map((item) => <button type="button" data-testid={`calendar-day-${item}`} key={item} onClick={() => setDay(item)} className={`grid aspect-square min-h-10 place-items-center rounded-lg text-xl font-bold transition ${item === selectedDay ? 'bg-blue-700 text-white shadow-md shadow-blue-200' : 'hover:bg-blue-50'}`}>{toFa(item)}</button>)}</div><div className="mt-4 flex gap-2"><Button testId="confirm-date" className="min-w-0 flex-1" onClick={() => choose(value)}>تأیید تاریخ</Button><Button kind="soft" onClick={close}>انصراف</Button></div></Modal>; }
function TimePicker({ initial, choose, close, allowLong, onInvalid }: { initial: string; choose: (value: string) => void; close: () => void; allowLong: boolean; onInvalid: () => void }) { const parts = toEnglishDigits(initial).split(':').map(digitsOnly); const [hour, setHour] = useState(parts[0] || ''); const [minute, setMinute] = useState(parts[1] || ''); const [activePart, setActivePart] = useState<'hour' | 'minute'>('hour'); const minuteInputRef = useRef<HTMLInputElement>(null); const maxHourDigits = allowLong ? 3 : 2; const setPart = (part: 'hour' | 'minute', value: string) => { const maxLength = part === 'hour' ? maxHourDigits : 2; const digits = digitsOnly(value).slice(0, maxLength); if (part === 'minute') { if (digits.length === 1 && Number(digits) > 5) return; if (digits.length === 2 && Number(digits) > 59) return; setMinute(digits); return; } if (!allowLong) { if (digits.length === 1 && Number(digits) > 2) return; if (digits.length === 2 && Number(digits) > 23) return; } else if (digits.length === 3 && Number(digits) > 100) return; if (part === 'hour') { setHour(digits); if (digits.length === maxHourDigits) { setActivePart('minute'); requestAnimationFrame(() => minuteInputRef.current?.focus()); } } }; const hourNumber = Number(hour || 0); const minuteNumber = Number(minute || 0); const valid = allowLong ? minute.length > 0 && hour.length > 0 && minuteNumber <= 59 : hour.length > 0 && minute.length > 0 && hourNumber <= 23 && minuteNumber <= 59; const value = toFa(`${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`); return <Modal title={allowLong ? 'ثبت جمع ساعت' : 'ثبت زمان'} close={close}><p className="mb-4 text-center text-sm font-bold text-slate-500">ساعت را ۲۴ ساعته وارد کنید</p><div dir="ltr" className="mb-5 flex items-end justify-center gap-2"><input data-testid="hour-box" type="text" inputMode="numeric" autoComplete="off" maxLength={maxHourDigits} value={toFa(hour)} placeholder="ساعت" onFocus={() => setActivePart('hour')} onChange={(event) => setPart('hour', event.target.value)} aria-label="ساعت" className={`min-w-0 flex-1 rounded-2xl border-2 p-3 text-center text-3xl font-bold ${activePart === 'hour' ? 'border-blue-700 bg-blue-50' : 'border-slate-200'}`} /><b className="pb-3 text-3xl">:</b><input ref={minuteInputRef} data-testid="minute-box" type="text" inputMode="numeric" autoComplete="off" maxLength={2} value={toFa(minute)} placeholder="دقیقه" onFocus={() => setActivePart('minute')} onChange={(event) => setPart('minute', event.target.value)} aria-label="دقیقه" className={`min-w-0 flex-1 rounded-2xl border-2 p-3 text-center text-3xl font-bold ${activePart === 'minute' ? 'border-blue-700 bg-blue-50' : 'border-slate-200'}`} /></div><div className="mt-5 flex gap-2"><Button testId="confirm-time" disabled={!hour && !minute} className="min-w-0 flex-1" onClick={() => { if (valid) choose(value); else onInvalid(); }}>تأیید</Button><Button kind="soft" onClick={close}>انصراف</Button></div></Modal>; }
export default App;
// WRS two-WebView login-to-kilometraj flow rebuild marker.