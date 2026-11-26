import { Component, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { registerPlugin } from '@capacitor/core';
import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import { AlertTriangle, Archive, ArrowRight, BarChart3, CalendarDays, Check, CheckCircle2, ChevronLeft, ChevronRight, ClipboardList, Clock3, Download, EllipsisVertical, FileChartColumn, FileImage, FileSpreadsheet, FileText, Hash, Home, Printer, Info, Mic, Pencil, Plus, RotateCcw, Save, Search, Settings2, Share2, ShieldCheck, Trash2, Sparkles, TimerReset, TrainFront, Upload, UserRound, Utensils, X } from 'lucide-react';
import { jalaliDayNumber, jalaliMonthLength, jalaliMonthStartOffset, parseJalaliDate, todayJalali, toEnglishDigits } from './dateUtils';
import FoodPlan from './FoodPlan';
import BrakePercentage from './BrakePercentage';
import SiemensColdDouble from './SiemensColdDouble';
import AtcMiddleBlock from './AtcMiddleBlock';
import PersistentImage from './PersistentImage';
import { extractRailColleague, extractRailRoute, extractRailTrain, extractRailTrainNumbers, normalizeRailSpeech, parseRailNumber, parseRailTime } from './persianSpeechBank';

type Month = { id: string; name: string; order: number; createdAt: number };
type Service = { id: string; monthId: string; number: number; createdAt: number; kind: 'passenger' | 'duty'; dutyType: 'دپو' | 'مانور' | ''; colleague: string; startDate: string; startTrain: string; startReserved: boolean; startTime: string; endDate: string; endTrain: string; endReserved: boolean; endTime: string; workDuration: string; belowRest: string; notes: string; manual: boolean };
type Leave = { id: string; monthId: string; date: string };
type Store = { months: Month[]; services: Service[]; leaves: Leave[]; numberingVersion?: number };
type ReportRow = { kind: 'service'; service: Service; date: string } | { kind: 'leave'; leave: Leave; date: string };
type Page = 'home' | 'months' | 'choose-service' | 'form' | 'list' | 'report' | 'backup' | 'creator' | 'voice-assistant' | 'leave' | 'seer' | 'food' | 'brake' | 'siemens-cold-double' | 'atc-middle-block';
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
const PRINT_SETTINGS_KEY = 'service-register-print-settings';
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
function emptyService(monthId: string, number: number): Service { return { id: makeId(), monthId, number, createdAt: Date.now(), kind: 'passenger', dutyType: '', colleague: '', startDate: '', startTrain: '', startTime: '', endDate: '', endTrain: '', endTime: '', workDuration: '', belowRest: '', notes: '', manual: false, startReserved: false, endReserved: false }; }
function absoluteMinutes(date: string, time: string): number | null { const parsed = parseJalaliDate(date); const parts = toEnglishDigits(time).split(':').map(digitsOnly).map(Number); if (!parsed || parts.length !== 2 || !validTime(time) || parts.some(Number.isNaN)) return null; return jalaliDayNumber(parsed.year, parsed.month, parsed.day) * 1440 + parts[0] * 60 + parts[1]; }
function formatMinutes(value: number): string { const minutes = Math.max(0, Math.trunc(value)); return toFa(`${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`); }
function parseDuration(value: string): number { const parts = toEnglishDigits(value).split(':').map(digitsOnly).map(Number); return parts.length === 2 && !parts.some(Number.isNaN) ? parts[0] * 60 + parts[1] : 0; }
function workDuration(startDate: string, startTime: string, endDate: string, endTime: string): string { const start = absoluteMinutes(startDate, startTime); const end = absoluteMinutes(endDate, endTime); return start !== null && end !== null && end >= start ? formatMinutes(end - start) : ''; }
function isIncomplete(service: Service): boolean { if (!service.colleague || !service.startDate || !validTime(service.startTime) || !service.endDate || !validTime(service.endTime) || !service.workDuration) return true; const start = absoluteMinutes(service.startDate, service.startTime); const end = absoluteMinutes(service.endDate, service.endTime); if (start === null || end === null || end < start) return true; return service.kind === 'duty' ? !service.dutyType : (!service.startReserved && !service.startTrain) || (!service.endReserved && !service.endTrain); }
function trainDisplay(service: Service, direction: 'start' | 'end'): string { return direction === 'start' ? (service.startReserved ? 'رزرو' : service.startTrain) : (service.endReserved ? 'رزرو' : service.endTrain); }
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
function migrateStore(raw: unknown): Store { if (!raw || typeof raw !== 'object') return { months: [], services: [], leaves: [], numberingVersion: 3 }; const source = raw as { months?: unknown[]; services?: unknown[]; leaves?: unknown[]; numberingVersion?: unknown }; const months = Array.isArray(source.months) ? source.months.map((item, index) => { const month = item as Partial<Month>; return { id: String(month.id || makeId()), name: String(month.name || ''), order: Number.isFinite(month.order) ? Number(month.order) : index, createdAt: Number(month.createdAt || Date.now() + index) }; }) .sort((a, b) => a.createdAt - b.createdAt || a.order - b.order) : []; const services = Array.isArray(source.services) ? source.services.map((item, index) => { const service = item as Partial<Service>; return { ...emptyService(String(service.monthId || ''), Number(service.number || index + 1)), ...service, kind: service.kind === 'duty' ? 'duty' : 'passenger', dutyType: service.dutyType === 'دپو' || service.dutyType === 'مانور' ? service.dutyType : '', id: String(service.id || makeId()), monthId: String(service.monthId || ''), number: Number(service.number || index + 1), createdAt: Number(service.createdAt || Date.now() + index), manual: Boolean(service.manual), startReserved: service.startReserved === true, endReserved: service.endReserved === true } as Service; }) : []; const needsMonthlyNumberMigration = Number(source.numberingVersion) < 3; const numberedServices = needsMonthlyNumberMigration ? (() => { const numberById = new Map<string, number>(); const byMonth = new Map<string, Service[]>(); services.forEach((service) => byMonth.set(service.monthId, [...(byMonth.get(service.monthId) || []), service])); byMonth.forEach((items) => items.sort((a, b) => a.createdAt - b.createdAt).forEach((service, index) => numberById.set(service.id, index + 1))); return services.map((service) => ({ ...service, number: numberById.get(service.id) || 1 })); })() : services; const monthIds = new Set(months.map((month) => month.id)); const leaves: Leave[] = Array.isArray(source.leaves) ? source.leaves.filter(isLeave).filter((leave) => monthIds.has(leave.monthId)) : []; return { months, services: orderAndRecalculate(numberedServices), leaves, numberingVersion: 3 }; }
function loadStore(): Store { try { return migrateStore(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')); } catch { return { months: [], services: [], leaves: [], numberingVersion: 3 }; } }
function loadPrintColumns(): PrintColumnKey[] { try { const saved = JSON.parse(localStorage.getItem(PRINT_SETTINGS_KEY) || 'null'); if (!Array.isArray(saved)) return DEFAULT_PRINT_COLUMNS; return PRINT_COLUMNS.map((column) => column.key).filter((key) => saved.includes(key)); } catch { return DEFAULT_PRINT_COLUMNS; } }
function isMonth(value: unknown): value is Month { if (!value || typeof value !== 'object') return false; const item = value as Partial<Month>; return typeof item.id === 'string' && Boolean(item.id) && typeof item.name === 'string' && Boolean(item.name.trim()) && Number.isFinite(item.order) && Number.isFinite(item.createdAt); }
function isService(value: unknown): value is Service { if (!value || typeof value !== 'object') return false; const item = value as Partial<Service>; return typeof item.id === 'string' && Boolean(item.id) && typeof item.monthId === 'string' && Number.isFinite(item.number) && Number.isFinite(item.createdAt) && ['colleague', 'startDate', 'startTrain', 'startTime', 'endDate', 'endTrain', 'endTime', 'workDuration', 'belowRest', 'notes'].every((key) => typeof item[key as keyof Service] === 'string') && typeof item.manual === 'boolean' && (item.kind === undefined || item.kind === 'passenger' || item.kind === 'duty') && (item.dutyType === undefined || item.dutyType === '' || item.dutyType === 'دپو' || item.dutyType === 'مانور') && (item.startReserved === undefined || typeof item.startReserved === 'boolean') && (item.endReserved === undefined || typeof item.endReserved === 'boolean'); }
function isLeave(value: unknown): value is Leave { if (!value || typeof value !== 'object') return false; const item = value as Partial<Leave>; return typeof item.id === 'string' && Boolean(item.id) && typeof item.monthId === 'string' && typeof item.date === 'string' && Boolean(parseJalaliDate(item.date)); }
function parseBackupFile(raw: unknown): BackupFile { if (!raw || typeof raw !== 'object') throw new Error('فایل انتخاب‌شده پشتیبان برنامه ثبت سرویس نیست.'); const backup = raw as Partial<BackupFile>; if (backup.fileType !== BACKUP_FILE_TYPE) throw new Error('فایل انتخاب‌شده پشتیبان برنامه ثبت سرویس نیست.'); if (backup.formatVersion !== BACKUP_FORMAT_VERSION) throw new Error('نسخه این فایل پشتیبان در برنامه فعلی پشتیبانی نمی‌شود.'); if (!Array.isArray(backup.months) || !backup.months.length) throw new Error('فایل پشتیبان ماه معتبری ندارد.'); const ids = new Set<string>(); backup.months.forEach((entry) => { if (!entry || !isMonth(entry.month) || !Array.isArray(entry.services) || entry.services.some((service) => !isService(service) || service.monthId !== entry.month.id) || (entry.leaves !== undefined && (!Array.isArray(entry.leaves) || entry.leaves.some((leave) => !isLeave(leave) || leave.monthId !== entry.month.id) || new Set(entry.leaves.map((leave) => toEnglishDigits(leave.date))).size !== entry.leaves.length))) throw new Error('ساختار ماه‌ها یا سرویس‌های فایل پشتیبان معتبر نیست.'); if (ids.has(entry.month.id)) throw new Error('فایل پشتیبان دارای شناسه ماه تکراری است.'); ids.add(entry.month.id); }); return backup as BackupFile; }
function backupDatePart(): string { const parts = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date()); const get = (type: Intl.DateTimeFormatPartTypes) => toEnglishDigits(parts.find((part) => part.type === type)?.value || ''); const year = get('year'); const month = get('month').padStart(2, '0'); const day = get('day').padStart(2, '0'); if (!parseJalaliDate(`${year}/${month}/${day}`)) throw new Error('تاریخ شمسی دستگاه در دسترس نیست.'); return toFa(`${year}-${month}-${day}`); }
function serviceSignature(service: Service): string { return [service.kind || 'passenger', service.dutyType || '', service.number, service.colleague, service.startDate, service.startTrain, service.startReserved === true, service.startTime, service.endDate, service.endTrain, service.endReserved === true, service.endTime, service.workDuration, service.notes].map(String).join('|'); }
function printCellValue(service: Service, key: PrintColumnKey): string { const startDay = parseJalaliDate(service.startDate); const endDay = parseJalaliDate(service.endDate); const dateLabel = service.kind === 'duty' && endDay && startDay && (endDay.year !== startDay.year || endDay.month !== startDay.month || endDay.day !== startDay.day) ? `${String(startDay.month).padStart(2, '0')}/${String(startDay.day).padStart(2, '0')} تا ${String(endDay.month).padStart(2, '0')}/${String(endDay.day).padStart(2, '0')}` : service.startDate; const values: Record<PrintColumnKey, string | number> = { serviceNumber: service.number, date: dateLabel, colleague: service.colleague, startTrain: service.kind === 'duty' ? `کشیک ${service.dutyType}` : trainDisplay(service, 'start'), startTime: service.startTime, endTrain: service.kind === 'duty' ? '' : trainDisplay(service, 'end'), endTime: service.endTime, workDuration: service.workDuration, belowRest: service.kind === 'duty' ? '' : service.belowRest, notes: service.notes }; return key === 'colleague' || key === 'notes' ? String(values[key] ?? '') : toFa(values[key] ?? ''); }
function printMonthDay(value: string): string { const parsed = parseJalaliDate(value); return parsed ? toFa(`${String(parsed.month).padStart(2, '0')}/${String(parsed.day).padStart(2, '0')}`) : toFa(value); }
function getStats(items: Service[], leaves: Leave[] = []) { return { count: items.length, passengerCount: items.filter((item) => item.kind !== 'duty').length, dutyCount: items.filter((item) => item.kind === 'duty').length, incomplete: items.filter(isIncomplete).length, leaveCount: leaves.length, work: formatMinutes(items.reduce((sum, item) => sum + parseDuration(item.workDuration), leaves.length * 480)), rest: formatMinutes(items.reduce((sum, item) => sum + parseDuration(item.belowRest), 0)) }; }
function reportRows(items: Service[], leaves: Leave[]): ReportRow[] { return [...items.map((service): ReportRow => ({ kind: 'service', service, date: service.startDate })), ...leaves.map((leave): ReportRow => ({ kind: 'leave', leave, date: leave.date }))].sort((a, b) => { const dateA = parseJalaliDate(a.date); const dateB = parseJalaliDate(b.date); const dayA = dateA ? jalaliDayNumber(dateA.year, dateA.month, dateA.day) : Number.MAX_SAFE_INTEGER; const dayB = dateB ? jalaliDayNumber(dateB.year, dateB.month, dateB.day) : Number.MAX_SAFE_INTEGER; if (dayA !== dayB) return dayA - dayB; const timeA = a.kind === 'service' ? absoluteMinutes(a.service.startDate, a.service.startTime) : null; const timeB = b.kind === 'service' ? absoluteMinutes(b.service.startDate, b.service.startTime) : null; if (timeA !== null && timeB !== null && timeA !== timeB) return timeA - timeB; if (a.kind !== b.kind) return a.kind === 'leave' ? -1 : 1; return (a.kind === 'service' ? a.service.createdAt : 0) - (b.kind === 'service' ? b.service.createdAt : 0) || (a.kind === 'service' ? a.service.id : a.leave.id).localeCompare(b.kind === 'service' ? b.service.id : b.leave.id); }); }
function splitReportPages(items: ReportRow[]): ReportRow[][] { const pages: ReportRow[][] = []; for (let index = 0; index < items.length; index += SERVICES_PER_REPORT_PAGE) pages.push(items.slice(index, index + SERVICES_PER_REPORT_PAGE)); return pages; }
function reportCellValue(row: ReportRow, key: PrintColumnKey, index: number): string { if (key === 'serviceNumber') return toFa(index + 1); if (row.kind === 'service') return printCellValue(row.service, key); if (key === 'date') return printMonthDay(row.leave.date); if (key === 'colleague' || key === 'notes') return 'مرخصی'; if (key === 'workDuration') return '۰۸:۰۰'; return ''; }
function getTodayLabel(): { weekday: string; day: string; month: string } { const parts = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { weekday: 'long', day: 'numeric', month: 'long' }).formatToParts(new Date()); const take = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || ''; return { weekday: take('weekday'), day: take('day'), month: take('month') }; }
function noticeKindFor(message: string): NoticeKind { if (/(موفق|آماده شد|کپی شد|ذخیره شد|ثبت شد|حذف شد|تغییر کرد|فراخوانی شد)/.test(message)) return 'success'; if (/(انجام نشد|خطا|الزامی|وجود ندارد|برقرار نیست|خالی است|معتبر نیست|پشتیبانی نمی‌شود)/.test(message)) return 'error'; if (/(ابتدا|انتخاب کنید|وارد کنید|ناقص|تذکر|حداقل)/.test(message)) return 'warning'; return 'info'; }
function Button({ children, onClick, kind = 'primary', testId, disabled, className = '' }: { children: React.ReactNode; onClick?: () => void; kind?: 'primary' | 'soft' | 'danger'; testId?: string; disabled?: boolean; className?: string }) { const palette = kind === 'danger' ? 'bg-red-50 text-red-700 hover:bg-red-100' : kind === 'soft' ? 'bg-blue-50 text-blue-800 hover:bg-blue-100' : 'bg-blue-700 text-white shadow-lg shadow-blue-200 hover:bg-blue-800'; return <button type="button" data-testid={testId} onClick={onClick} disabled={disabled} className={`min-h-11 rounded-2xl px-4 py-2 text-sm font-extrabold transition active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-40 ${palette} ${className}`}>{children}</button>; }
function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) { return <div className={`section-card p-4 sm:p-5 ${className}`}>{children}</div>; }
function Header({ title, back, compact = false }: { title: string; back: () => void; compact?: boolean }) { return <header className={`${compact ? 'mb-3' : 'mb-6'} grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2`}><button type="button" data-testid="back" onClick={back} className="grid h-11 w-11 place-items-center rounded-2xl bg-white shadow-sm ring-1 ring-slate-100"><ArrowRight className="h-5 w-5" /></button><h1 className="min-w-0 text-center text-xl font-black">{title}</h1><span /></header>; }
function DieselRobot({ size = 'normal' }: { size?: 'small' | 'medium' | 'normal' }) { const small = size === 'small'; const medium = size === 'medium'; return <svg aria-hidden="true" viewBox="0 0 120 112" className={small ? 'h-12 w-12' : medium ? 'h-28 w-28' : 'h-36 w-36'} fill="none"><path d="M34 14V7h52v7" stroke="#F8FAFC" strokeWidth="4" strokeLinecap="round"/><circle cx="60" cy="7" r="4" fill="#FBBF24"/><path d="M18 43 27 24q3-7 12-7h42q9 0 12 7l9 19v43q0 8-8 8H26q-8 0-8-8V43Z" fill="#E8F1FF" stroke="#A9C8F5" strokeWidth="3"/><path d="M27 37q1-9 10-9h46q9 0 10 9v24H27V37Z" fill="#17356F"/><rect x="33" y="35" width="21" height="17" rx="6" fill="#8DD8FF"/><rect x="66" y="35" width="21" height="17" rx="6" fill="#8DD8FF"/><path d="M39 43h9M72 43h9" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round"/><path d="M47 68q13 12 26 0" stroke="#17356F" strokeWidth="4" strokeLinecap="round"/><path d="M12 49h6M102 49h6" stroke="#FBBF24" strokeWidth="5" strokeLinecap="round"/><path d="M28 77h64" stroke="#17356F" strokeWidth="4" strokeLinecap="round"/><circle cx="36" cy="94" r="8" fill="#17356F" stroke="#A9C8F5" strokeWidth="3"/><circle cx="84" cy="94" r="8" fill="#17356F" stroke="#A9C8F5" strokeWidth="3"/><path d="M44 84h32" stroke="#FBBF24" strokeWidth="4" strokeLinecap="round"/></svg>; }
// Voice assistant: natural-language service parsing, route extraction, and live transcript visibility.
class VoiceAssistantErrorBoundary extends Component<{ children: React.ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  componentDidCatch(error: Error) {
    console.error('خطای رندر دستیار صوتی سیربوک:', error);
  }
  render() {
    if (this.state.error) {
      return <section data-testid="voice-assistant-crash" className="rounded-3xl border border-red-200 bg-white p-5 text-right shadow-sm">
        <h2 className="font-black text-red-800">دستیار صوتی با خطای داخلی روبه‌رو شد</h2>
        <p className="mt-2 text-sm leading-7 text-slate-700">به‌جای صفحه سفید، جزئیات خطا ثبت شد. لطفاً از این صفحه عکس بگیرید تا بتوانیم علت را دقیق اصلاح کنیم.</p>
        <p className="mt-3 break-words rounded-xl bg-red-50 p-3 text-xs leading-6 text-red-900" dir="ltr">{this.state.error}</p>
        <button type="button" onClick={() => this.setState({ error: null })} className="mt-4 rounded-xl bg-[#112764] px-4 py-3 text-sm font-bold text-white">تلاش دوباره</button>
      </section>;
    }
    return this.props.children;
  }
}
function VoiceAssistantPage({ back, monthId, serviceNumber, onComplete }: {
  back: () => void;
  monthId: string;
  serviceNumber: number;
  services: Service[];
  onComplete: (values: Partial<Service>) => void;
  onSavePartial: (values: Partial<Service>) => void;
  onUpdateExisting: (values: Service) => void;
}) {
  type VoiceField = 'colleague' | 'startDate' | 'startTrain' | 'startTime' | 'endDate' | 'endTrain' | 'endTime';
  type VoiceCue = { field: VoiceField; end: number; tail: string };
  const [kind,setKind]=useState<Service['kind']|null>(null);
  const [status,setStatus]=useState<'idle'|'preparing'|'listening'|'error'>('idle');
  const [liveValues,setLiveValues]=useState<Partial<Service>>({});
  const [pendingField,setPendingField]=useState<VoiceField|null>(null);
  const [errorText,setErrorText]=useState('');
  const transcriptRef=useRef('');
  const partialRef=useRef('');
  const listeningRef=useRef(false);
  const stoppingRef=useRef(false);
  const kindRef=useRef<Service['kind']|null>(null);
  const liveValuesRef=useRef<Partial<Service>>({});
  const pendingFieldRef=useRef<VoiceField|null>(null);

  const selectKind=(value:Service['kind'])=>{
    const changed=kindRef.current!==null&&kindRef.current!==value;
    kindRef.current=value;
    setKind(value);
    const next=changed?{kind:value}:{...liveValuesRef.current,kind:value};
    liveValuesRef.current=next;
    setLiveValues(next);
    pendingFieldRef.current=null;
    setPendingField(null);
  };

  const dateValue=(raw:string):string|null=>{
    const spoken=normalizeRailSpeech(raw);
    const relative:Record<string,number>={امروز:0,'تاریخ امروز':0,دیروز:-1,پریروز:-2,فردا:1,'پس فردا':2};
    const relativeKey=Object.keys(relative).find(key=>spoken.includes(key));
    if(relativeKey){
      const target=new Date();
      target.setDate(target.getDate()+relative[relativeKey]);
      const parts=new Intl.DateTimeFormat('en-u-ca-persian',{year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(target);
      const get=(type:Intl.DateTimeFormatPartTypes)=>toEnglishDigits(parts.find(part=>part.type===type)?.value||'');
      const value=get('year')+'/'+get('month').padStart(2,'0')+'/'+get('day').padStart(2,'0');
      return parseJalaliDate(value)?toFa(value):null;
    }
    const numeric=toEnglishDigits(spoken).replace(/[.]/g,'/').match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
    if(numeric){
      const value=numeric[1]+'/'+numeric[2].padStart(2,'0')+'/'+numeric[3].padStart(2,'0');
      return parseJalaliDate(value)?toFa(value):null;
    }
    const months=['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
    const monthIndex=months.findIndex(name=>spoken.includes(name));
    if(monthIndex>=0){
      const before=spoken.slice(0,spoken.indexOf(months[monthIndex])).trim();
      const dayText=(before.match(/([\u0600-\u06FF0-9۰-۹]+(?:\s+و\s+[\u0600-\u06FF0-9۰-۹]+)?)(?:\s*)$/u)||[])[1]||'';
      const day=dayText?parseRailNumber(dayText):null;
      const yearParts=new Intl.DateTimeFormat('en-u-ca-persian',{year:'numeric'}).formatToParts(new Date());
      const currentYear=Number(toEnglishDigits(yearParts.find(part=>part.type==='year')?.value||''));
      const yearMatch=toEnglishDigits(spoken).match(/14\d{2}/);
      const year=yearMatch?Number(yearMatch[0]):currentYear;
      if(day!==null&&day>=1&&day<=31){
        const value=year+'/'+String(monthIndex+1).padStart(2,'0')+'/'+String(day).padStart(2,'0');
        return parseJalaliDate(value)?toFa(value):null;
      }
    }
    return null;
  };

  const parseSpokenService=(raw:string,selectedKind:Service['kind']):Partial<Service>=>{
    const text=normalizeRailSpeech(raw);
    const values:Partial<Service>={kind:selectedKind};
    const colleague=extractRailColleague(text);
    if(colleague)values.colleague=colleague;

    if(selectedKind==='duty'){
      if(/دپو/u.test(text))values.dutyType='دپو';
      else if(/مانور/u.test(text))values.dutyType='مانور';
    }else{
      const outbound=extractRailTrain(text,'outbound');
      const inbound=extractRailTrain(text,'inbound');
      if(outbound)values.startTrain=outbound;
      if(inbound)values.endTrain=inbound;
      if(/(?:رزرو\s*(?:قطار\s*)?رفت|قطار\s*رفت\s*رزرو)/u.test(text))values.startReserved=true;
      if(/(?:رزرو\s*(?:قطار\s*)?برگشت|قطار\s*برگشت\s*رزرو)/u.test(text))values.endReserved=true;
    }

    const startDateMatch=text.match(/(?:تاریخ\s*(?:قطار\s*)?رفت|تاریخ\s*شروع)\s*(.*?)(?=\s+(?:تاریخ|کد|شماره|ساعت|همکار|توضیحات|توضیح)(?:\s|$)|$)/u);
    if(startDateMatch){
      const date=dateValue(startDateMatch[1]);
      if(date)values.startDate=date;
    }
    const endDateMatch=text.match(/(?:تاریخ\s*(?:قطار\s*)?برگشت|تاریخ\s*پایان)\s*(.*?)(?=\s+(?:تاریخ|کد|شماره|ساعت|همکار|توضیحات|توضیح)(?:\s|$)|$)/u);
    if(endDateMatch){
      const date=dateValue(endDateMatch[1]);
      if(date)values.endDate=date;
    }

    const startTimeMatch=text.match(/(?:ساعت\s*(?:قطار\s*)?رفت|ساعت\s*شروع)\s*(.*?)(?=\s+(?:تاریخ|کد|شماره|ساعت|همکار|توضیحات|توضیح)(?:\s|$)|$)/u);
    if(startTimeMatch){
      const time=parseRailTime(startTimeMatch[1]);
      if(time)values.startTime=time;
    }
    const endTimeMatch=text.match(/(?:ساعت\s*(?:قطار\s*)?برگشت|ساعت\s*پایان)\s*(.*?)(?=\s+(?:تاریخ|کد|شماره|ساعت|همکار|توضیحات|توضیح)(?:\s|$)|$)/u);
    if(endTimeMatch){
      const time=parseRailTime(endTimeMatch[1]);
      if(time)values.endTime=time;
    }

    const duration=text.match(/(?:مدت\s*کار|جمع\s*ساعت\s*کار|ساعت\s*کارم?)\s*(?:من)?\s*([۰-۹0-9]+|[\u0600-\u06FF\s‌]+?)\s*(?:ساعت|بود|است|،|$)/u);
    if(duration){
      const hours=parseRailNumber(duration[1]);
      if(hours!==null&&hours>=0&&hours<=999){
        values.workDuration=String(hours).padStart(2,'0')+':00';
        values.manual=true;
      }
    }

    const route=extractRailRoute(text);
    const routeNotes=[route.origin?'مبدأ: '+route.origin:'',route.destination?'مقصد: '+route.destination:''].filter(Boolean);
    const notes=text.match(/(?:توضیحات|توضیح)\s*[:：]?\s*(.+)$/u);
    if(notes)routeNotes.push(notes[1].trim());
    if(routeNotes.length)values.notes=routeNotes.join('؛ ');
    return values;
  };

  const findLatestCue=(text:string):VoiceCue|null=>{
    const patterns:Array<{field:VoiceField;pattern:RegExp}>=[
      {field:'colleague',pattern:/(?:همکارم?|نام\s*همکار)(?:\s+به\s+نام)?/gu},
      {field:'startDate',pattern:/(?:تاریخ\s*(?:قطار\s*)?رفت|تاریخ\s*شروع)/gu},
      {field:'endDate',pattern:/(?:تاریخ\s*(?:قطار\s*)?برگشت|تاریخ\s*پایان)/gu},
      {field:'startTrain',pattern:/(?:کد|شماره)\s*قطار\s*رفت|قطار\s*رفت\s*(?:کد|شماره)/gu},
      {field:'endTrain',pattern:/(?:کد|شماره)\s*قطار\s*برگشت|قطار\s*برگشت\s*(?:کد|شماره)/gu},
      {field:'startTime',pattern:/(?:ساعت\s*(?:قطار\s*)?رفت|ساعت\s*شروع)/gu},
      {field:'endTime',pattern:/(?:ساعت\s*(?:قطار\s*)?برگشت|ساعت\s*پایان)/gu}
    ];
    let latest:{field:VoiceField;index:number;end:number}|null=null;
    for(const item of patterns){
      for(const match of text.matchAll(item.pattern)){
        const index=match.index??-1;
        if(index>=0&&(!latest||index>latest.index))latest={field:item.field,index,end:index+match[0].length};
      }
    }
    if(!latest)return null;
    return {field:latest.field,end:latest.end,tail:text.slice(latest.end).trim()};
  };

  const parsePendingValue=(field:VoiceField,raw:string,fullText:string):string|null=>{
    const value=normalizeRailSpeech(raw).replace(/^(?:آقای|اقای|جناب|خانم|مهندس)\s*/u,'').trim();
    if(!value)return null;
    if(field==='colleague'){
      const extracted=extractRailColleague(fullText);
      const name=extracted||value.split(/\s+(?:تاریخ|کد|شماره|ساعت|قطار|توضیحات|توضیح)\s*/u)[0].trim();
      return name&&!/^(?:تاریخ|کد|شماره|ساعت|قطار|امروز|فردا|دیروز)$/u.test(name)?name:null;
    }
    if(field==='startDate'||field==='endDate')return dateValue(value);
    if(field==='startTrain'||field==='endTrain'){
      if(/\sو$/u.test(value))return null;
      const number=parseRailNumber(value.replace(/^(?:کد|شماره|قطار)\s*/u,''));
      return number!==null&&number>0&&number<=9999?String(number):null;
    }
    if(field==='startTime'||field==='endTime')return parseRailTime(value);
    return null;
  };

  const applyVoiceText=(raw:string)=>{
    const text=normalizeRailSpeech(raw);
    if(!text)return;
    if(!kindRef.current){
      if(/(?:کشیک|شیفت\s*کشیک)/u.test(text))selectKind('duty');
      else if(/(?:مسافری|مسافر)/u.test(text))selectKind('passenger');
    }
    const selectedKind=kindRef.current;
    if(!selectedKind)return;

    const parsed=parseSpokenService(text,selectedKind);
    const patch:Partial<Service>={};
    Object.entries(parsed).forEach(([key,value])=>{
      if(value!==undefined&&value!==null&&value!==''&&(key!=='manual'||value===true)){
        (patch as Record<string,unknown>)[key]=value;
      }
    });

    const cue=findLatestCue(text);
    if(cue){
      const value=parsePendingValue(cue.field,cue.tail,text);
      if(value!==null){
        (patch as Record<string,unknown>)[cue.field]=value;
        pendingFieldRef.current=null;
        setPendingField(null);
      }else{
        pendingFieldRef.current=cue.field;
        setPendingField(cue.field);
      }
    }else if(pendingFieldRef.current){
      const value=parsePendingValue(pendingFieldRef.current,text,text);
      if(value!==null){
        (patch as Record<string,unknown>)[pendingFieldRef.current]=value;
        pendingFieldRef.current=null;
        setPendingField(null);
      }
    }

    if(Object.keys(patch).length){
      const merged={...liveValuesRef.current,...patch,kind:selectedKind};
      liveValuesRef.current=merged;
      setLiveValues(merged);
    }
  };

  const transferToForm=()=>{
    const selectedKind=kindRef.current;
    if(!selectedKind)return;
    const spokenValues=liveValuesRef.current;
    const duration=spokenValues.manual
      ?(spokenValues.workDuration||'')
      :workDuration(spokenValues.startDate||'',spokenValues.startTime||'',spokenValues.endDate||'',spokenValues.endTime||'');
    onComplete({
      ...spokenValues,
      kind:selectedKind,
      monthId,
      number:serviceNumber,
      id:makeId(),
      createdAt:Date.now(),
      workDuration:duration,
      belowRest:selectedKind==='duty'?'۰۰:۰۰':'',
      startReserved:spokenValues.startReserved===true,
      endReserved:spokenValues.endReserved===true
    });
  };

  useEffect(()=>{
    let active=true;
    const subscriptions:Array<{remove:()=>Promise<void>}>=[];

    const attach=async()=>{
      const listeners=await Promise.all([
        AndroidSpeech.addListener('partialResult',event=>{
          if(!active||!listeningRef.current)return;
          const value=String(event?.text||'').trim();
          if(!value)return;
          partialRef.current=value;
          applyVoiceText([transcriptRef.current,value].filter(Boolean).join(' '));
        }),
        AndroidSpeech.addListener('result',event=>{
          if(!active||(!listeningRef.current&&!stoppingRef.current))return;
          const value=String(event?.text||'').trim();
          if(!value)return;
          transcriptRef.current=[transcriptRef.current,value].filter(Boolean).join(' ');
          partialRef.current='';
          applyVoiceText(transcriptRef.current);
        }),
        AndroidSpeech.addListener('speechError',event=>{
          if(!active)return;
          listeningRef.current=false;
          stoppingRef.current=false;
          setStatus('error');
          setErrorText(String(event?.message||'خطا در تشخیص گفتار آفلاین.'));
        })
      ]);
      if(active)subscriptions.push(...listeners);
      else listeners.forEach(item=>{void item.remove();});
    };
    void attach().catch(error=>{
      if(active){
        setStatus('error');
        setErrorText(error instanceof Error?error.message:'اتصال میکروفون ممکن نشد.');
      }
    });
    return()=>{
      active=false;
      listeningRef.current=false;
      subscriptions.forEach(item=>{void item.remove();});
      void AndroidSpeech.stop().catch(()=>undefined);
    };
  },[]);

  const finishSpeech=async()=>{
    if(stoppingRef.current)return;
    stoppingRef.current=true;
    let result:{stopped:boolean;text?:string}|undefined;
    try{
      result=await AndroidSpeech.stop();
    }catch(error){
      listeningRef.current=false;
      stoppingRef.current=false;
      setStatus('error');
      setErrorText(error instanceof Error?error.message:'توقف میکروفون ناموفق بود.');
      return;
    }
    const finalNative=String(result?.text||'').trim();
    if(finalNative){
      transcriptRef.current=finalNative;
      partialRef.current='';
      applyVoiceText(finalNative);
    }else if(partialRef.current){
      applyVoiceText([transcriptRef.current,partialRef.current].filter(Boolean).join(' '));
    }
    listeningRef.current=false;
    stoppingRef.current=false;
    setStatus('idle');
  };

  const startSpeech=async()=>{
    if(status==='preparing')return;
    if(status==='listening'){
      await finishSpeech();
      return;
    }
    setStatus('preparing');
    setErrorText('');
    transcriptRef.current='';
    partialRef.current='';
    stoppingRef.current=false;
    try{
      listeningRef.current=true;
      await AndroidSpeech.start();
      setStatus('listening');
    }catch(error){
      listeningRef.current=false;
      stoppingRef.current=false;
      setStatus('error');
      setErrorText(error instanceof Error?error.message:'راه‌اندازی موتور گفتار آفلاین ناموفق بود.');
    }
  };

  const fieldLabel=(field:VoiceField)=>({
    colleague:'همکار',
    startDate:'تاریخ قطار رفت',
    startTrain:'کد قطار رفت',
    startTime:'ساعت قطار رفت',
    endDate:'تاریخ قطار برگشت',
    endTrain:'کد قطار برگشت',
    endTime:'ساعت قطار برگشت'
  }[field]);

  const fieldRow=(label:string,value:string|undefined,field?:VoiceField)=>{
    const waiting=Boolean(field&&pendingField===field);
    return <div key={label} className={'flex min-h-12 items-center justify-between gap-3 rounded-xl border px-3 py-2 '+(waiting?'border-amber-300 bg-amber-50':'border-slate-100 bg-slate-50')}>
      <span className="text-xs font-bold text-slate-600">{label}</span>
      <span className={'min-w-0 text-left text-sm font-black '+(value?'text-[#112764]':'text-slate-400')}>{value?toFa(value):waiting?'منتظر مقدار…':'هنوز وارد نشده'}</span>
    </div>;
  };

  return <section data-testid="voice-assistant-page" className="pb-28">
    <header className="mb-3 grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2">
      <button type="button" onClick={back} className="grid h-11 w-11 place-items-center rounded-2xl bg-white shadow-sm ring-1 ring-slate-100"><ArrowRight className="h-5 w-5"/></button>
      <h1 className="text-center text-xl font-black">ثبت صوتی سرویس</h1>
      <span/>
    </header>

    <div className="mb-3 rounded-[20px] bg-gradient-to-br from-[#112764] to-[#244887] px-4 py-3 text-white shadow-lg">
      <div className="flex items-center gap-3">
        <DieselRobot size="small"/>
        <div className="min-w-0">
          <h2 className="text-sm font-black">دیزل‌یار</h2>
          <p className="mt-1 text-xs leading-6 text-blue-100">صحبت کن؛ هر اطلاعات همان لحظه در فیلد خودش نمایش داده می‌شود.</p>
        </div>
      </div>
    </div>

    <div className="mb-3 rounded-[22px] border border-blue-100 bg-white p-4 shadow-sm">
      <p className="mb-3 text-sm font-black text-slate-800">نوع سرویس را انتخاب کن یا نام آن را بگو</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={()=>selectKind('passenger')} className={'min-h-12 rounded-xl border text-sm font-black '+(kind==='passenger'?'border-blue-700 bg-blue-50 text-blue-900':'border-slate-200 bg-white text-slate-600')}>مسافری</button>
        <button type="button" onClick={()=>selectKind('duty')} className={'min-h-12 rounded-xl border text-sm font-black '+(kind==='duty'?'border-blue-700 bg-blue-50 text-blue-900':'border-slate-200 bg-white text-slate-600')}>کشیک</button>
      </div>
    </div>

    {kind&&<div data-testid="voice-live-fields" className="mb-3 rounded-[22px] border border-blue-100 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-black text-[#112764]">اطلاعات ثبت‌شده به‌صورت زنده</h2>
        <span className="rounded-full bg-blue-50 px-2 py-1 text-[10px] font-bold text-blue-800">{kind==='duty'?'کشیک':'مسافری'}</span>
      </div>
      <div className="space-y-2">
        {fieldRow('همکار',liveValues.colleague,'colleague')}
        {kind==='duty'
          ? <>{fieldRow('نوع کشیک',liveValues.dutyType)}{fieldRow('تاریخ شروع',liveValues.startDate,'startDate')}{fieldRow('ساعت شروع',liveValues.startTime,'startTime')}{fieldRow('تاریخ پایان',liveValues.endDate,'endDate')}{fieldRow('ساعت پایان',liveValues.endTime,'endTime')}</>
          : <>{fieldRow('تاریخ قطار رفت',liveValues.startDate,'startDate')}{fieldRow('کد قطار رفت',liveValues.startTrain,'startTrain')}{fieldRow('ساعت قطار رفت',liveValues.startTime,'startTime')}{fieldRow('تاریخ قطار برگشت',liveValues.endDate,'endDate')}{fieldRow('کد قطار برگشت',liveValues.endTrain,'endTrain')}{fieldRow('ساعت قطار برگشت',liveValues.endTime,'endTime')}{liveValues.startReserved===true&&fieldRow('وضعیت قطار رفت','رزرو')}{liveValues.endReserved===true&&fieldRow('وضعیت قطار برگشت','رزرو')}</>}
        {liveValues.notes&&fieldRow('توضیحات',liveValues.notes)}
      </div>
      {pendingField&&<p className="mt-3 text-xs font-bold text-amber-800">منتظر مقدار برای «{fieldLabel(pendingField)}» هستم.</p>}
    </div>}

    <div className="rounded-[22px] border border-blue-100 bg-white p-4 shadow-lg">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-sm font-black text-slate-800">{status==='preparing'?'در حال آماده‌سازی موتور آفلاین…':status==='listening'?'میکروفون روشن است؛ ادامه بده':status==='error'?'میکروفون آماده نشد':'برای شروع صحبت، میکروفون را لمس کن'}</span>
        <span className="text-xs text-slate-400">آفلاین</span>
      </div>
      <div className="flex flex-col items-center gap-2">
        <button type="button" data-testid="voice-microphone" onClick={()=>{void startSpeech();}} disabled={status==='preparing'} className={'grid h-16 w-16 place-items-center rounded-full text-white shadow-md transition active:scale-95 disabled:opacity-40 '+(status==='listening'?'bg-rose-600 shadow-rose-200':'bg-[#112764] shadow-blue-200')} aria-label={status==='listening'?'خاموش کردن میکروفون':'روشن کردن میکروفون'}>
          <span className={status==='listening'?'animate-pulse':''}><Mic className="h-7 w-7"/></span>
        </button>
        <p className="text-center text-xs font-bold text-slate-600">{status==='preparing'?'بار اول ممکن است چند لحظه برای آماده‌سازی مدل زمان ببرد.':status==='listening'?'برای پایان شنیدن، دوباره میکروفون را لمس کن.':'میکروفون تا وقتی خودت خاموشش نکنی روشن می‌ماند.'}</p>
        {status==='error'&&<p className="text-center text-xs leading-6 text-rose-700">{errorText}</p>}
        <p className="text-center text-[10px] leading-5 text-slate-500">تشخیص گفتار فارسی روی خود گوشی انجام می‌شود و به اینترنت نیاز ندارد.</p>
      </div>
    </div>

    <button type="button" data-testid="voice-transfer-to-form" onClick={transferToForm} disabled={!kind} className="mt-3 min-h-12 w-full rounded-xl bg-[#112764] px-4 py-3 text-sm font-black text-white shadow-md disabled:cursor-not-allowed disabled:opacity-40">تأیید اطلاعات و ادامه در فرم ثبت سرویس</button>
    <p className="mt-2 px-2 text-center text-[11px] leading-6 text-slate-400">اطلاعات فقط پس از بررسی شما و زدن دکمه «ثبت سرویس» ذخیره می‌شود.</p>
  </section>;
}
function BottomNavigation({ page, goHome, goServices, goReport, goCreator, goVoiceAssistant }: { page: Page; goHome: () => void; goServices: () => void; goReport: () => void; goCreator: () => void; goVoiceAssistant: () => void }) { const items = [{ key: 'home', label: 'خانه', icon: Home, action: goHome, active: page === 'home' }, { key: 'services', label: 'سرویس‌ها', icon: ClipboardList, action: goServices, active: page === 'list' || page === 'form' || page === 'months' }, { key: 'report', label: 'گزارش', icon: BarChart3, action: goReport, active: page === 'report' }, { key: 'creator', label: 'دستیار', icon: Sparkles, action: goCreator, active: page === 'seer' || page === 'food' || page === 'brake' || page === 'siemens-cold-double' || page === 'atc-middle-block' }] as const; return <nav aria-label="ناوبری اصلی" className="bottom-nav safe-bottom fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-3xl bg-[#112764] px-2 pt-0 shadow-[0_-10px_30px_rgba(17,39,100,.18)]"><div className="grid grid-cols-5 items-end">{items.slice(0,2).map((item) => { const Icon = item.icon; return <button key={item.key} type="button" data-testid={`nav-${item.key}`} onClick={item.action} className={`flex h-[62px] min-w-0 flex-col items-center justify-center gap-1 px-1 text-[11px] font-bold transition active:scale-95 ${item.active ? 'text-white' : 'text-blue-200'}`}><Icon className={`h-5 w-5 ${item.active ? 'stroke-[2.5]' : ''}`} /><span className="max-w-full truncate">{item.label}</span></button>; })}<button type="button" data-testid="nav-voice-assistant" onClick={goVoiceAssistant} aria-label="دستیار صوتی ثبت سرویس" className="relative -mt-5 flex h-[82px] min-w-0 flex-col items-center justify-center rounded-t-[18px] border border-b-0 border-blue-300/40 bg-[#1D3978] text-white shadow-[0_-5px_18px_rgba(0,0,0,.12)] transition active:scale-95"><DieselRobot size="small"/><span className="mt-0.5 text-[10px] font-black">دیزل‌یار</span></button>{items.slice(2).map((item) => { const Icon = item.icon; return <button key={item.key} type="button" data-testid={`nav-${item.key}`} onClick={item.action} className={`flex h-[62px] min-w-0 flex-col items-center justify-center gap-1 px-1 text-[11px] font-bold transition active:scale-95 ${item.active ? 'text-white' : 'text-blue-200'}`}><Icon className={`h-5 w-5 ${item.active ? 'stroke-[2.5]' : ''}`} /><span className="max-w-full truncate">{item.label}</span></button>; })}</div></nav>; }
function Modal({ title, children, close }: { title: string; children: React.ReactNode; close: () => void }) { return <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-900/45 p-3 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}><div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-[28px] bg-white p-4 shadow-2xl sm:p-5"><div className="mb-4 flex items-center justify-between gap-3"><b className="text-lg">{title}</b><button type="button" data-testid="close-modal" onClick={close} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl hover:bg-slate-100"><X className="h-5 w-5" /></button></div>{children}</div></div>; }
function Label({ children, required = false }: { children: React.ReactNode; required?: boolean }) { return <label className="field-label"><span>{children}</span>{required && <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-600">اجباری</span>}</label>; }
function Picker({ value, onClick, testId, clock = false, placeholder = 'انتخاب کنید' }: { value: string; onClick: () => void; testId: string; clock?: boolean; placeholder?: string }) { return <button type="button" data-testid={testId} onClick={onClick} className="input justify-between text-right"><span className={`min-w-0 truncate ${value ? 'font-extrabold' : 'text-slate-400'}`}>{value || placeholder}</span>{clock ? <Clock3 className="h-5 w-5 shrink-0 text-blue-700" /> : <CalendarDays className="h-5 w-5 shrink-0 text-blue-700" />}</button>; }
function ActionMenu({ label, children, testId }: { label: string; children: React.ReactNode; testId: string }) { return <details className="action-menu relative shrink-0"><summary data-testid={testId} aria-label={label} className="grid h-11 w-11 cursor-pointer list-none place-items-center rounded-xl text-slate-600 hover:bg-slate-100 active:bg-blue-50"><EllipsisVertical className="h-6 w-6" /></summary><div className="absolute left-0 top-[calc(100%+6px)] z-30 w-44 overflow-hidden rounded-2xl border border-slate-100 bg-white p-1.5 shadow-2xl">{children}</div></details>; }
function MenuButton({ children, onClick, danger = false, testId }: { children: React.ReactNode; onClick: () => void; danger?: boolean; testId: string }) { return <button type="button" data-testid={testId} onClick={(event) => { const details = event.currentTarget.closest('details'); if (details) details.open = false; onClick(); }} className={`flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-right text-sm font-bold ${danger ? 'text-red-700 hover:bg-red-50' : 'text-slate-700 hover:bg-blue-50'}`}>{children}</button>; }
function TripCard({ kind, date, code, reserved, time, dateClick, timeClick, codeChange, reservedChange }: { kind: 'رفت' | 'برگشت'; date: string; code: string; reserved: boolean; time: string; dateClick: () => void; timeClick: () => void; codeChange: (value: string) => void; reservedChange: (value: boolean) => void }) { const start = kind === 'رفت'; return <Card className="p-0"><div className="flex items-center gap-3 border-b border-blue-50 bg-gradient-to-l from-blue-50/80 to-white px-4 py-4 sm:px-5"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-blue-700 text-white"><TrainFront className="h-5 w-5" /></span><div><h2 className="font-black">اطلاعات قطار {kind}</h2><p className="mt-0.5 text-xs text-slate-500">مشخصات حرکت {kind} را وارد کنید</p></div></div><div className="space-y-3 p-3 sm:p-5"><div className="flex min-w-0 items-center gap-2"><div className="flex w-28 shrink-0 items-center gap-1 text-sm font-bold text-slate-700"><span>تاریخ {kind}</span>{start && <span className="rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] text-red-600">اجباری</span>}</div><Picker testId={`date-${kind}`} value={date} onClick={dateClick} /></div><div className="flex min-w-0 items-center gap-2"><div className="w-28 shrink-0 text-sm font-bold text-slate-700">کد قطار {kind}</div><div className="flex min-w-0 flex-1 items-center gap-2"><input data-testid={`code-${kind}`} inputMode="numeric" disabled={reserved} value={reserved ? '' : code} onChange={(event) => codeChange(event.target.value)} className="input min-w-0 flex-1 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 disabled:opacity-60" placeholder={reserved ? 'رزرو' : start ? 'مثلاً ۳۱۸' : 'مثلاً ۳۱۹'} /><label className={`reserve-option shrink-0 ${reserved ? 'reserve-option-selected' : ''}`}><input data-testid={`reserved-${kind}`} type="checkbox" checked={reserved} onChange={(event) => reservedChange(event.target.checked)} />رزرو</label></div></div>{reserved && <p data-testid={`reserved-hint-${kind}`} className="-mt-1 pe-28 text-xs leading-6 text-blue-800">لطفاً کد قطار رزرو را در توضیحات ثبت کنید</p>}<div className="flex min-w-0 items-center gap-2"><div className="w-28 shrink-0 text-sm font-bold text-slate-700">ساعت قطار {kind}</div><Picker testId={`time-${kind}`} value={time} onClick={timeClick} clock /></div></div></Card>; }

function LocalDataWarning() { return <div className="flex min-w-0 items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-right text-sm leading-7 text-red-900"><AlertTriangle aria-hidden="true" className="mt-1 h-5 w-5 shrink-0 text-red-600" /><p className="min-w-0 break-words">توجه: اطلاعات ثبت‌شده در این برنامه در حافظه تلفن همراه شما ذخیره می‌شود و از فضای ابری استفاده نمی‌شود. مسئولیت حفظ و نگهداری اطلاعات بر عهده کاربر است و سازنده برنامه مسئولیتی در قبال از دست رفتن اطلاعات نخواهد داشت.</p></div>; }
// Keep app maintenance builds on the existing published version unless explicitly requested.

type SavedNativeFile = { fileName: string; mimeType: string; uri: string };
type NativeDownloadsPlugin = { saveFile(options: { fileName: string; mimeType: string; data: string }): Promise<{ saved: boolean; uri: string }>; openFile(options: { uri: string; mimeType: string }): Promise<{ opened: boolean }> };
const NativeDownloads = registerPlugin<NativeDownloadsPlugin>('NativeDownloads');

type AndroidSpeechPlugin = {
  start(): Promise<{ listening: boolean }>;
  stop(): Promise<{ stopped: boolean; text?: string }>;
  addListener(eventName: string, listenerFunc: (event: any) => void): Promise<{ remove: () => Promise<void> }>;
};
const AndroidSpeech = registerPlugin<AndroidSpeechPlugin>('AndroidSpeech');

const currentJalaliDate = (offsetDays = 0): string => {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const parts = new Intl.DateTimeFormat('en-u-ca-persian', { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => toEnglishDigits(parts.find((part) => part.type === type)?.value || '');
  const value = get('year') + '/' + get('month').padStart(2, '0') + '/' + get('day').padStart(2, '0');
  return parseJalaliDate(value) ? toFa(value) : '';
};

function parseSpokenJalaliDate(raw: string): string {
  const text = normalizeRailSpeech(raw);
  const relative: Record<string, number> = { 'امروز': 0, 'تاریخ امروز': 0, 'دیروز': -1, 'پریروز': -2, 'فردا': 1, 'پس فردا': 2 };
  const relativeKey = Object.keys(relative).find((key) => text.includes(key));
  if (relativeKey) return currentJalaliDate(relative[relativeKey]);
  const numeric = toEnglishDigits(text).match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (numeric) {
    const value = numeric[1] + '/' + numeric[2].padStart(2, '0') + '/' + numeric[3].padStart(2, '0');
    return parseJalaliDate(value) ? toFa(value) : '';
  }
  const shortNumeric = toEnglishDigits(text).match(/(?:^|\s)(\d{1,2})[/-](\d{1,2})[/-](14\d{2})(?:\s|$)/);
  if (shortNumeric) {
    const value = shortNumeric[3] + '/' + shortNumeric[2].padStart(2, '0') + '/' + shortNumeric[1].padStart(2, '0');
    return parseJalaliDate(value) ? toFa(value) : '';
  }
  const months = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  const monthIndex = months.findIndex((month) => text.includes(month));
  if (monthIndex >= 0) {
    const monthName = months[monthIndex];
    const before = text.slice(0, text.indexOf(monthName)).trim();
    const after = text.slice(text.indexOf(monthName) + monthName.length).trim();
    const dayText = (before.match(/([\u0600-\u06FF0-9۰-۹]+(?:\s+و\s+[\u0600-\u06FF0-9۰-۹]+)?)$/u) || [])[1] || '';
    const day = dayText ? parseRailNumber(dayText) : null;
    const yearMatch = toEnglishDigits(text).match(/14\d{2}/);
    let year = yearMatch ? Number(yearMatch[0]) : 0;
    if (!year && after) {
      const spokenYear = parseRailNumber(after.replace(/سال|هجری|شمسی/g, '').trim());
      if (spokenYear !== null) year = spokenYear < 1000 ? 1000 + spokenYear : spokenYear;
    }
    if (!year) {
      const yearParts = new Intl.DateTimeFormat('en-u-ca-persian', { year: 'numeric' }).formatToParts(new Date());
      year = Number(toEnglishDigits(yearParts.find((part) => part.type === 'year')?.value || ''));
    }
    if (day !== null && day >= 1 && day <= 31) {
      const value = year + '/' + String(monthIndex + 1).padStart(2, '0') + '/' + String(day).padStart(2, '0');
      return parseJalaliDate(value) ? toFa(value) : '';
    }
  }
  const parts = text.split(/\s+/).filter(Boolean);
  if (parts.length >= 3) {
    const day = parseRailNumber(parts[0]);
    const month = parseRailNumber(parts[1]);
    const yearNumber = parseRailNumber(parts.slice(2).join(' '));
    if (day !== null && month !== null && yearNumber !== null && day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      const year = yearNumber < 1000 ? 1000 + yearNumber : yearNumber;
      const value = year + '/' + String(month).padStart(2, '0') + '/' + String(day).padStart(2, '0');
      return parseJalaliDate(value) ? toFa(value) : '';
    }
  }
  return '';
}

function parsePassengerVoiceFields(raw: string): Partial<Service> {
  const text = normalizeRailSpeech(raw);
  const patch: Partial<Service> = {};
  const colleague = extractRailColleague(text);
  if (colleague) patch.colleague = colleague;

  const outboundTrain = extractRailTrain(text, 'outbound');
  const inboundTrain = extractRailTrain(text, 'inbound');
  if (outboundTrain) patch.startTrain = toFa(outboundTrain);
  if (inboundTrain) patch.endTrain = toFa(inboundTrain);
  const trainNumbers = extractRailTrainNumbers(text);
  if (!patch.startTrain && trainNumbers[0]) patch.startTrain = toFa(trainNumbers[0]);
  if (!patch.endTrain && trainNumbers.length > 1) patch.endTrain = toFa(trainNumbers[1]);

  const captureAfter = (pattern: RegExp): string => {
    const match = text.match(pattern);
    return match && match[1] ? match[1].trim() : '';
  };
  const startDateText = captureAfter(/(?:تاریخ\s*(?:قطار\s*)?رفت|رفت\s*تاریخ)\s*(.+?)(?=\s+(?:کد|قطار|ساعت|رزرو|تاریخ|همکار|توضیحات|توضیح|برگشت)(?=\s|$)|$)/u);
  const endDateText = captureAfter(/(?:تاریخ\s*(?:قطار\s*)?برگشت|برگشت\s*تاریخ)\s*(.+?)(?=\s+(?:کد|قطار|ساعت|رزرو|تاریخ|همکار|توضیحات|توضیح)(?=\s|$)|$)/u);
  const startDate = startDateText ? parseSpokenJalaliDate(startDateText) : '';
  const endDate = endDateText ? parseSpokenJalaliDate(endDateText) : '';
  if (startDate) patch.startDate = startDate;
  if (endDate) patch.endDate = endDate;
  if (!patch.startDate && !patch.endDate && !/تاریخ\s*(?:قطار\s*)?(?:رفت|برگشت)/u.test(text)) {
    const standalone = parseSpokenJalaliDate(text);
    if (standalone && /امروز|دیروز|پریروز|فردا|پس\s*فردا/u.test(text)) patch.startDate = standalone;
  }

  const startTimeText = captureAfter(/(?:ساعت\s*)?(?:قطار\s*)?رفت\s*(?:ساعت\s*)?(.+?)(?=\s+(?:تاریخ|کد|قطار|ساعت|رزرو|همکار|توضیحات|توضیح|برگشت)(?=\s|$)|$)/u);
  const endTimeText = captureAfter(/(?:ساعت\s*)?(?:قطار\s*)?برگشت\s*(?:ساعت\s*)?(.+?)(?=\s+(?:تاریخ|کد|قطار|ساعت|رزرو|همکار|توضیحات|توضیح)(?=\s|$)|$)/u);
  const startTime = startTimeText ? parseRailTime(startTimeText) : null;
  const endTime = endTimeText ? parseRailTime(endTimeText) : null;
  if (startTime) patch.startTime = toFa(startTime);
  if (endTime) patch.endTime = toFa(endTime);

  if (/(?:قطار\s*رفت|رفت\s*قطار).{0,35}رزرو|رزرو.{0,35}(?:قطار\s*رفت|رفت\s*قطار)/u.test(text)) {
    patch.startReserved = true;
    patch.startTrain = '';
  }
  if (/(?:قطار\s*برگشت|برگشت\s*قطار).{0,35}رزرو|رزرو.{0,35}(?:قطار\s*برگشت|برگشت\s*قطار)/u.test(text)) {
    patch.endReserved = true;
    patch.endTrain = '';
  }
  return patch;
}

function PassengerVoiceMic({ onPatch, onBusyChange }: { onPatch: (patch: Partial<Service>) => void; onBusyChange: (busy: boolean) => void }) {
  const [status, setStatus] = useState<'idle' | 'preparing' | 'listening' | 'finishing' | 'error'>('idle');
  const [errorText, setErrorText] = useState('');
  const listeningRef = useRef(false);
  const transcriptRef = useRef('');
  const onPatchRef = useRef(onPatch);
  onPatchRef.current = onPatch;

  const applyTranscript = (raw: string) => {
    const patch = parsePassengerVoiceFields(raw);
    if (Object.keys(patch).length) onPatchRef.current(patch);
  };

  useEffect(() => {
    let active = true;
    const subscriptions: Array<{ remove: () => Promise<void> }> = [];
    const attach = async () => {
      const [resultListener, errorListener] = await Promise.all([
        AndroidSpeech.addListener('result', (event) => {
          if (!active || !listeningRef.current) return;
          const segment = String(event?.text || '').trim();
          if (!segment) return;
          transcriptRef.current = transcriptRef.current ? transcriptRef.current + ' ' + segment : segment;
          applyTranscript(transcriptRef.current);
        }),
        AndroidSpeech.addListener('speechError', (event) => {
          if (!active) return;
          listeningRef.current = false;
          setStatus('error');
          onBusyChange(false);
          setErrorText(String(event?.message || 'خطا در تشخیص گفتار.'));
        })
      ]);
      if (active) subscriptions.push(resultListener, errorListener);
      else {
        void resultListener.remove();
        void errorListener.remove();
      }
    };
    void attach().catch((error) => {
      if (active) {
        setStatus('error');
        onBusyChange(false);
        setErrorText(error instanceof Error ? error.message : 'اتصال میکروفون ممکن نشد.');
      }
    });
    return () => {
      active = false;
      listeningRef.current = false;
      onBusyChange(false);
      subscriptions.forEach((item) => { void item.remove(); });
      void AndroidSpeech.stop().catch(() => undefined);
    };
  }, []);

  const toggle = async () => {
    if (status === 'preparing' || status === 'finishing') return;
    if (listeningRef.current) {
      setStatus('finishing');
      try {
        const result = await AndroidSpeech.stop();
        const finalText = String(result?.text || transcriptRef.current).trim();
        if (finalText) applyTranscript(finalText);
        transcriptRef.current = '';
        listeningRef.current = false;
        onBusyChange(false);
        setStatus('idle');
      } catch (error) {
        listeningRef.current = false;
        onBusyChange(false);
        setStatus('error');
        setErrorText(error instanceof Error ? error.message : 'پایان شنود ممکن نشد.');
      }
      return;
    }
    transcriptRef.current = '';
    setErrorText('');
    onBusyChange(true);
    setStatus('preparing');
    try {
      listeningRef.current = true;
      await AndroidSpeech.start();
      setStatus('listening');
    } catch (error) {
      listeningRef.current = false;
      onBusyChange(false);
      setStatus('error');
      setErrorText(error instanceof Error ? error.message : 'راه‌اندازی میکروفون ناموفق بود.');
    }
  };

  return <div className="flex min-w-0 flex-col items-center gap-1">
    <button type="button" data-testid="voice-form-microphone" onClick={() => { void toggle(); }} disabled={status === 'preparing' || status === 'finishing'} aria-label={status === 'listening' ? 'توقف ورود صوتی' : 'شروع ورود صوتی'} className={'flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl px-3 py-3 text-sm font-extrabold shadow-lg transition active:scale-[.98] disabled:opacity-40 ' + (status === 'listening' ? 'bg-rose-600 text-white shadow-rose-200' : 'bg-[#112764] text-white shadow-blue-200')}>
      <Mic className={'h-5 w-5 shrink-0 ' + (status === 'listening' ? 'animate-pulse' : '')} />
      <span>{status === 'preparing' ? 'آماده‌سازی…' : status === 'finishing' ? 'پایان…' : status === 'listening' ? 'توقف میکروفون' : status === 'error' ? 'تلاش دوباره' : 'میکروفون'}</span>
    </button>
    {status === 'listening' && <span className="text-[10px] font-bold text-emerald-700">در حال شنیدن؛ فرم را اسکرول کن و صحبت کن</span>}
    {status === 'error' && <span role="alert" className="text-center text-[10px] leading-5 text-rose-700">{errorText}</span>}
  </div>;
}

async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  return btoa(binary);
}

function App() {
  const [store, setStore] = useState<Store>(loadStore); const [leaveMonthId, setLeaveMonthId] = useState(''); const [leaveDate, setLeaveDate] = useState(''); const [editingLeaveId, setEditingLeaveId] = useState<string | null>(null); const [page, setPage] = useState<Page>('home'); const [chooserFromList, setChooserFromList] = useState(false); const [monthAction, setMonthAction] = useState<'new' | 'list'>('new'); const [monthId, setMonthId] = useState(''); const [form, setForm] = useState<Service>(() => emptyService('', 1)); const [editing, setEditing] = useState(false); const [formVoiceBusy, setFormVoiceBusy] = useState(false); const [notice, setNoticeState] = useState<Notice | null>(null); const [modal, setModal] = useState<ModalKind>(null); const [monthName, setMonthName] = useState(''); const [activeMonth, setActiveMonth] = useState<Month | null>(null); const [serviceToDelete, setServiceToDelete] = useState<Service | null>(null); const [pendingDeletion, setPendingDeletion] = useState<PendingDeletion | null>(null); const [dateTarget, setDateTarget] = useState<'startDate' | 'endDate'>('startDate'); const [timeTarget, setTimeTarget] = useState<'startTime' | 'endTime' | 'workDuration'>('startTime'); const [search, setSearch] = useState(''); const [reportMonthId, setReportMonthId] = useState(''); const [savedName, setSavedName] = useState(loadSavedReportField('fullName')); const [savedCode, setSavedCode] = useState(loadSavedReportField('personalCode')); const [reportInfo, setReportInfo] = useState<ReportInfo>(() => ({ ...emptyReportInfo(), fullName: loadSavedReportField('fullName'), personalCode: loadSavedReportField('personalCode') })); const [manualPrintSummary, setManualPrintSummary] = useState(loadManualPrintSummary); const [reportDateTarget, setReportDateTarget] = useState<'fromDate' | 'toDate'>('fromDate'); const [outputKind, setOutputKind] = useState<OutputKind | null>(null); const [outputBusy, setOutputBusy] = useState(false); const [savedFileInfo, setSavedFileInfo] = useState<SavedNativeFile | null>(null); const [todayTick, setTodayTick] = useState(() => Date.now()); const [printColumns, setPrintColumns] = useState<PrintColumnKey[]>(loadPrintColumns); const [backupMonthIds, setBackupMonthIds] = useState<string[]>([]); const [pendingBackup, setPendingBackup] = useState<BackupFile | null>(null); const backupInputRef = useRef<HTMLInputElement>(null);
  const setNotice = (message: string, kind?: NoticeKind) => setNoticeState(message ? { message, kind: kind || noticeKindFor(message) } : null);
  const openReport = () => { setReportMonthId(''); setReportInfo({ ...emptyReportInfo(), fullName: savedName, personalCode: savedCode }); setOutputKind(null); setPage('report'); };
  const saveReportField = (field: 'fullName' | 'personalCode') => { const value = reportInfo[field].trim(); if (!value) return setNotice(field === 'fullName' ? 'نام و نام خانوادگی را وارد کنید.' : 'کد انحصاری را وارد کنید.', 'warning'); try { localStorage.setItem(field === 'fullName' ? REPORT_NAME_KEY : REPORT_CODE_KEY, value); if (field === 'fullName') setSavedName(value); else setSavedCode(value); setReportInfo((current) => ({ ...current, [field]: value })); setNotice(field === 'fullName' ? 'نام و نام خانوادگی ذخیره شد.' : 'کد انحصاری ذخیره شد.', 'success'); } catch { setNotice('ذخیره اطلاعات در این دستگاه ممکن نشد.', 'error'); } };
  const deleteReportField = (field: 'fullName' | 'personalCode') => { const value = field === 'fullName' ? savedName : savedCode; if (!value) return setNotice('اطلاعات ذخیره‌شده‌ای برای حذف وجود ندارد.', 'warning'); setPendingDeletion({ kind: 'report', field }); setModal('confirm-delete'); };
  const confirmPendingDeletion = () => { if (!pendingDeletion) return; if (pendingDeletion.kind === 'leave') { const id = pendingDeletion.id; updateStore((current) => ({ ...current, leaves: current.leaves.filter((item) => item.id !== id) })); if (editingLeaveId === id) { setEditingLeaveId(null); setLeaveDate(''); } setNotice('مرخصی حذف شد.', 'success'); } else { const field = pendingDeletion.field; try { localStorage.setItem(field === 'fullName' ? REPORT_NAME_KEY : REPORT_CODE_KEY, ''); if (field === 'fullName') setSavedName(''); else setSavedCode(''); setReportInfo((current) => ({ ...current, [field]: '' })); setNotice(field === 'fullName' ? 'نام حذف شد.' : 'کد انحصاری حذف شد.', 'success'); } catch { setNotice('حذف اطلاعات ذخیره‌شده در این دستگاه ممکن نشد.', 'error'); } } setPendingDeletion(null); setModal(null); };
  useEffect(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(store)), [store]); useEffect(() => localStorage.setItem(PRINT_SETTINGS_KEY, JSON.stringify(printColumns)), [printColumns]); useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNoticeState(null), 3000); return () => window.clearTimeout(timer); }, [notice]); useEffect(() => { const timer = window.setInterval(() => setTodayTick(Date.now()), 60000); return () => window.clearInterval(timer); }, []); useEffect(() => { if (page === 'creator') window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); }, [page]);
  useEffect(() => {
    let active = true;
    let removeListener: (() => void) | undefined;
    CapacitorApp.addListener('backButton', () => {
      if (modal) { setModal(null); return; }
      if (page === 'home') { void CapacitorApp.exitApp(); return; }
      if (page === 'voice-assistant') { setPage('home'); return; }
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
  const updateStore = (change: (current: Store) => Store) => setStore((current) => { const next = change(current); return { ...next, numberingVersion: 3, services: orderAndRecalculate(next.services) }; });
  const selectedMonth = store.months.find((item) => item.id === monthId); const reportMonth = store.months.find((item) => item.id === reportMonthId); const nextServiceNumber = Math.max(0, ...store.services.filter((item) => item.monthId === monthId).map((item) => item.number || 0)) + 1; const todayLabel = useMemo(() => getTodayLabel(), [todayTick]);
  const monthServices = useMemo(() => store.services.filter((item) => item.monthId === monthId).sort(compareServices), [store.services, monthId]);
  const filteredServices = useMemo(() => { const query = normalizeSearch(search); const visible = query ? monthServices.filter((service) => normalizeSearch([service.colleague, service.startDate, service.endDate, service.startTrain, service.endTrain, service.dutyType].join(' ')).includes(query)) : monthServices; return [...visible].sort((a, b) => b.number - a.number || a.id.localeCompare(b.id)); }, [monthServices, search]);
  const reportItems = useMemo(() => store.services.filter((service) => service.monthId === reportMonthId).sort(compareServices), [store.services, reportMonthId]); const reportLeaves = useMemo(() => store.leaves.filter((leave) => leave.monthId === reportMonthId), [store.leaves, reportMonthId]); const rowsForReport = useMemo(() => reportRows(reportItems, reportLeaves), [reportItems, reportLeaves]); const monthLeaves = useMemo(() => store.leaves.filter((leave) => leave.monthId === leaveMonthId).sort((a, b) => { const first = parseJalaliDate(a.date)!; const second = parseJalaliDate(b.date)!; return jalaliDayNumber(first.year, first.month, first.day) - jalaliDayNumber(second.year, second.month, second.day) || a.id.localeCompare(b.id); }), [store.leaves, leaveMonthId]); const selectedPrintColumns = useMemo(() => PRINT_COLUMNS.filter((column) => printColumns.includes(column.key)), [printColumns]);
  const setServiceField = (field: keyof Service, value: string | boolean) => setForm((current) => { const next = { ...current, [field]: value } as Service; if (field === 'startReserved' && value === true) next.startTrain = ''; if (field === 'endReserved' && value === true) next.endTrain = ''; if (['startDate', 'startTime', 'endDate', 'endTime'].includes(field) && !current.manual) next.workDuration = workDuration(next.startDate, next.startTime, next.endDate, next.endTime); return next; }); const applyPassengerVoicePatch = (patch: Partial<Service>) => setForm((current) => { const next = { ...current, ...patch }; if (!next.endDate && next.endTime && next.startDate) next.endDate = next.startDate; if (patch.startReserved === true) next.startTrain = ''; if (patch.endReserved === true) next.endTrain = ''; if (!current.manual && ['startDate', 'startTime', 'endDate', 'endTime'].some((key) => patch[key as keyof Service] !== undefined)) next.workDuration = workDuration(next.startDate, next.startTime, next.endDate, next.endTime); return next; });
  const openMonth = (month: Month) => { setMonthId(month.id); setSearch(''); if (monthAction === 'new') { setChooserFromList(false); setPage('choose-service'); } else setPage('list'); };
  const saveMonth = () => { const name = normalizeName(monthName); if (!name) return setNotice('نام ماه را وارد کنید.'); if (store.months.some((item) => normalizeName(item.name) === name && item.id !== activeMonth?.id)) return setNotice('این ماه قبلاً ثبت شده است.'); updateStore((current) => activeMonth ? { ...current, months: current.months.map((item) => item.id === activeMonth.id ? { ...item, name } : item) } : { ...current, months: [...current.months, { id: makeId(), name, order: current.months.length, createdAt: Date.now() }] }); setModal(null); setActiveMonth(null); setMonthName(''); setNotice(activeMonth ? 'نام ماه با موفقیت تغییر کرد.' : 'ماه با موفقیت ثبت شد.', 'success'); };
  const saveService = () => { if (!form.colleague.trim()) return setNotice('وارد کردن نام همکار الزامی است.'); if (!form.startDate) return setNotice('انتخاب تاریخ شروع الزامی است.'); if (form.kind === 'duty') { if (!form.dutyType) return setNotice('نوع کشیک را انتخاب کنید.'); if (form.endDate && form.startTime && form.endTime) { const start = absoluteMinutes(form.startDate, form.startTime); const end = absoluteMinutes(form.endDate, form.endTime); if (start === null || end === null) return setNotice('ساعت شروع و پایان کشیک را بررسی کنید.', 'error'); if (end < start) return setNotice('زمان پایان کشیک نمی‌تواند قبل از زمان شروع باشد.', 'error'); } } const normalized = { ...form, colleague: form.colleague.trim(), startTrain: form.kind === 'duty' || form.startReserved ? '' : form.startTrain, endTrain: form.kind === 'duty' || form.endReserved ? '' : form.endTrain, startReserved: form.kind === 'duty' ? false : form.startReserved, endReserved: form.kind === 'duty' ? false : form.endReserved, belowRest: form.kind === 'duty' ? '۰۰:۰۰' : form.belowRest }; updateStore((current) => editing ? { ...current, services: current.services.map((item) => item.id === normalized.id ? normalized : item) } : { ...current, services: [...current.services, normalized] }); setNotice(editing ? (form.kind === 'duty' ? 'کشیک با موفقیت ویرایش شد.' : 'سرویس با موفقیت ویرایش شد.') : (form.kind === 'duty' ? 'کشیک با موفقیت ثبت شد.' : 'سرویس با موفقیت ثبت شد.'), 'success'); setPage('list'); };
  const confirmServiceDelete = () => { if (!serviceToDelete) return; updateStore((current) => ({ ...current, services: current.services.filter((item) => item.id !== serviceToDelete.id) })); setModal(null); setServiceToDelete(null); setNotice('سرویس حذف شد و زیر استراحت‌ها دوباره محاسبه شدند.'); };
  const saveLeave = () => { if (!store.months.some((month) => month.id === leaveMonthId)) return setNotice('ابتدا یک ماه معتبر انتخاب کنید.', 'error'); if (!parseJalaliDate(leaveDate)) return setNotice('تاریخ مرخصی را انتخاب کنید.', 'warning'); if (store.leaves.some((leave) => leave.monthId === leaveMonthId && toEnglishDigits(leave.date) === toEnglishDigits(leaveDate) && leave.id !== editingLeaveId)) return setNotice('برای این تاریخ در این ماه مرخصی ثبت شده است.', 'warning'); const leave: Leave = { id: editingLeaveId || makeId(), monthId: leaveMonthId, date: leaveDate }; updateStore((current) => ({ ...current, leaves: editingLeaveId ? current.leaves.map((item) => item.id === editingLeaveId ? leave : item) : [...current.leaves, leave] })); setEditingLeaveId(null); setLeaveDate(''); setNotice('مرخصی با موفقیت ثبت شد.', 'success'); };
  const outputRows = (items: ReportRow[], offset: number) => items.map((row, index) => selectedPrintColumns.map((column) => reportCellValue(row, column.key, offset + index))); const reportSummaryText = (summary: ReturnType<typeof getStats>) => `تعداد سرویس: ${manualPrintSummary ? toFa(summary.count) : ''}     |     تعداد مرخصی: ${manualPrintSummary ? toFa(summary.leaveCount) : ''}     |     مجموع ساعت کار: ${manualPrintSummary ? summary.work : ''}     |     مجموع زیر استراحت: ${manualPrintSummary ? summary.rest : ''}`; const outputFileName = (extension: 'xlsx' | 'pdf' | 'jpg', pageNumber?: number) => `سیربوک_${safeFilePart(reportMonth?.name || '')}${pageNumber && pageNumber > 1 ? `_${toFa(pageNumber)}` : ''}.${extension}`; const reportMetaValues = () => [`نام و نام خانوادگی: ${reportInfo.fullName || '—'}`, `کد انحصاری: ${toFa(reportInfo.personalCode || '—')}`, `تاریخ از: ${toFa(reportInfo.fromDate || '—')}`, `تا تاریخ: ${toFa(reportInfo.toDate || '—')}`];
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
  const createBackup = () => { if (!backupMonthIds.length) return setNotice('حداقل یک ماه را برای پشتیبان‌گیری انتخاب کنید.', 'warning'); const selected = store.months.filter((month) => backupMonthIds.includes(month.id)); const payload: BackupFile = { fileType: BACKUP_FILE_TYPE, formatVersion: BACKUP_FORMAT_VERSION, createdAt: new Date().toISOString(), appVersion: __APP_VERSION__, months: selected.map((month) => ({ month: { ...month }, services: store.services.filter((service) => service.monthId === month.id).map((service) => ({ ...service })), leaves: store.leaves.filter((leave) => leave.monthId === month.id).map((leave) => ({ ...leave })) })) }; const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }); const file = new File([blob], `سیربوک_${backupDatePart()}.json`, { type: blob.type }); saveOutputFile(file); };
  const chooseBackupFile = async (file?: File) => { if (!file) return; try { if (file.size > 10 * 1024 * 1024) throw new Error('حجم فایل پشتیبان بیشتر از حد مجاز است.'); const parsed = parseBackupFile(JSON.parse(await file.text())); setPendingBackup(parsed); setModal('restore-choice'); } catch (error) { console.error('بررسی فایل پشتیبان ناموفق بود:', error); setPendingBackup(null); setNotice(error instanceof Error ? error.message : 'فایل پشتیبان معتبر نیست.', 'error'); } finally { if (backupInputRef.current) backupInputRef.current.value = ''; } };
  const restoreBackup = (mode: RestoreMode) => { if (!pendingBackup) return; try { let importedMonths = 0; let importedServices = 0; let skippedMonths = 0; let skippedServices = 0; updateStore((current) => { const months = current.months.map((month) => ({ ...month })); let services = current.services.map((service) => ({ ...service })); let leaves = current.leaves.map((leave) => ({ ...leave })); const usedLeaveIds = new Set(leaves.map((leave) => leave.id)); const usedMonthIds = new Set(months.map((month) => month.id)); const usedServiceIds = new Set(services.map((service) => service.id)); pendingBackup.months.forEach(({ month: sourceMonth, services: sourceServices, leaves: sourceLeaves = [] }) => { const existing = months.find((month) => month.id === sourceMonth.id || normalizeName(month.name) === normalizeName(sourceMonth.name)); if (existing && mode === 'skip') { skippedMonths += 1; skippedServices += sourceServices.length; return; } let targetMonth: Month; if (existing) { targetMonth = existing; if (mode === 'replace') { Object.assign(targetMonth, { ...sourceMonth, id: existing.id, order: existing.order }); services = services.filter((service) => service.monthId !== existing.id); leaves = leaves.filter((leave) => leave.monthId !== existing.id); } } else { const id = usedMonthIds.has(sourceMonth.id) ? makeId() : sourceMonth.id; targetMonth = { ...sourceMonth, id, order: months.length }; months.push(targetMonth); usedMonthIds.add(id); importedMonths += 1; } const existingForMonth = services.filter((service) => service.monthId === targetMonth.id); const signatures = new Set(existingForMonth.map(serviceSignature)); sourceServices.forEach((sourceService) => { const duplicate = mode === 'merge' && (existingForMonth.some((service) => service.id === sourceService.id) || signatures.has(serviceSignature(sourceService))); if (duplicate) { skippedServices += 1; return; } const id = usedServiceIds.has(sourceService.id) ? makeId() : sourceService.id; const restored = { ...sourceService, kind: sourceService.kind === 'duty' ? 'duty' as const : 'passenger' as const, dutyType: sourceService.dutyType === 'دپو' || sourceService.dutyType === 'مانور' ? sourceService.dutyType : '', id, monthId: targetMonth.id, startReserved: sourceService.startReserved === true, endReserved: sourceService.endReserved === true }; services.push(restored); usedServiceIds.add(id); signatures.add(serviceSignature(restored)); importedServices += 1; }); sourceLeaves.forEach((sourceLeave) => { if (leaves.some((leave) => leave.monthId === targetMonth.id && toEnglishDigits(leave.date) === toEnglishDigits(sourceLeave.date))) return; const id = usedLeaveIds.has(sourceLeave.id) ? makeId() : sourceLeave.id; leaves.push({ ...sourceLeave, id, monthId: targetMonth.id }); usedLeaveIds.add(id); }); if (existing && mode === 'replace') importedMonths += 1; }); return { months, services, leaves, numberingVersion: 3 }; }); setModal(null); setPendingBackup(null); const skipped = skippedMonths || skippedServices ? ` ${toFa(skippedMonths)} ماه و ${toFa(skippedServices)} سرویس تکراری وارد نشد.` : ''; setNotice(`${toFa(importedMonths)} ماه و ${toFa(importedServices)} سرویس با موفقیت فراخوانی شد.${skipped}`, 'success'); } catch (error) { console.error('فراخوانی پشتیبان ناموفق بود:', error); setNotice('فراخوانی اطلاعات انجام نشد و اطلاعات فعلی بدون تغییر باقی ماند.', 'error'); } };
  const prepareOutput = async (label: string, kind: OutputKind, builder: () => Promise<File[]>) => { if (outputBusy) return; if (!reportMonth || !safeFilePart(reportMonth.name)) return setNotice('ابتدا ماه کارکرد معتبر را انتخاب کنید.', 'warning'); if (!rowsForReport.length) return setNotice('برای این ماه سرویس یا مرخصی برای گزارش وجود ندارد.'); const historyKey = `${reportMonth.id}:${kind}`; const history = readOutputHistory(); setOutputBusy(true); setNotice('فایل در حال آماده‌سازی است.', 'info'); try { const files = await builder(); if (!files.length) throw new Error('خروجی خالی است.'); await saveGeneratedFiles(files); if (!history.includes(historyKey)) { try { localStorage.setItem(OUTPUT_HISTORY_KEY, JSON.stringify([...history, historyKey])); } catch (error) { console.warn('ثبت تاریخچه نام خروجی ممکن نشد:', error); } } } catch (error) { console.error('ساخت یا ذخیره خروجی ناموفق بود:', label, error); setNotice('ساخت یا ذخیره فایل انجام نشد. دوباره تلاش کنید.', 'error'); } finally { setOutputBusy(false); } };
  const startSelectedOutput = () => { if (!outputKind) return setNotice('نوع خروجی را انتخاب کنید.'); if (!reportMonthId) return setNotice('ماه کارکرد را انتخاب کنید.'); if (!selectedPrintColumns.length) return setNotice('حداقل یک ستون را برای گزارش انتخاب کنید.', 'warning'); const configurations: Record<OutputKind, { label: string; build: () => Promise<File[]> }> = { excel: { label: 'گزارش اکسل', build: buildExcel }, pdf: { label: 'گزارش پی‌دی‌اف', build: buildPdf }, jpg: { label: 'تصویر گزارش', build: buildImages } }; const selected = configurations[outputKind]; void prepareOutput(selected.label, outputKind, selected.build); };
  const setCenteredRange = (sheet: XLSX.WorkSheet, start: number, end: number, row: number, fontSize = 12, bold = false) => { for (let column = start; column <= end; column += 1) { const address = XLSX.utils.encode_cell({ r: row, c: column }); if (!sheet[address]) sheet[address] = { t: 's', v: '' }; sheet[address].s = { alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 }, font: { name: 'Vazirmatn', sz: fontSize, bold, color: { rgb: '000000' } }, fill: { fgColor: { rgb: 'FFFFFF' } }, border: { top: { style: 'thin', color: { rgb: '000000' } }, bottom: { style: 'thin', color: { rgb: '000000' } }, left: { style: 'thin', color: { rgb: '000000' } }, right: { style: 'thin', color: { rgb: '000000' } } } }; } };
  const buildExcel = async (): Promise<File[]> => { const pages = splitReportPages(rowsForReport); const columnCount = selectedPrintColumns.length; if (!columnCount) throw new Error('ستونی برای گزارش انتخاب نشده است.'); const totalColumnWeight = selectedPrintColumns.reduce((sum, column) => sum + column.width, 0); const rows: unknown[][] = []; const rowHeights: Array<{ hpt: number }> = []; const pageBreakRows: number[] = []; const sections: Array<{ titleRow: number; infoRow: number; headerRow: number; firstServiceRow: number; lastServiceRow: number; spacerRow: number | null; summaryRow: number }> = []; const serviceAreaHeight = 450; pages.forEach((items, pageIndex) => { if (pageIndex > 0) pageBreakRows.push(rows.length); const titleRow = rows.length; rows.push(['مشخصات گزارش کارکرد']); rowHeights.push({ hpt: 22 }); const infoRow = rows.length; rows.push([reportMetaValues().join('     |     ')]); rowHeights.push({ hpt: 28 }); const headerRow = rows.length; rows.push(selectedPrintColumns.map((column) => column.label)); rowHeights.push({ hpt: 24 }); const serviceRowHeight = Math.min(36, serviceAreaHeight / Math.max(items.length, 1)); const firstServiceRow = rows.length; outputRows(items, pageIndex * SERVICES_PER_REPORT_PAGE).forEach((row) => { rows.push(row); rowHeights.push({ hpt: serviceRowHeight }); }); const lastServiceRow = rows.length - 1; const usedServiceHeight = serviceRowHeight * items.length; let spacerRow: number | null = null; if (usedServiceHeight < serviceAreaHeight) { spacerRow = rows.length; rows.push(Array(columnCount).fill('')); rowHeights.push({ hpt: serviceAreaHeight - usedServiceHeight }); } const summaryRow = rows.length; rows.push([reportSummaryText(getStats(reportItems, reportLeaves))]); rowHeights.push({ hpt: 34 }); sections.push({ titleRow, infoRow, headerRow, firstServiceRow, lastServiceRow, spacerRow, summaryRow }); }); const sheet = XLSX.utils.aoa_to_sheet(rows); sheet['!views'] = [{ rightToLeft: true }]; sheet['!cols'] = selectedPrintColumns.map((column) => ({ wch: Math.max(8, Math.round((column.width / totalColumnWeight) * 120)) })); sheet['!rows'] = rowHeights; sheet['!pageSetup'] = { orientation: 'landscape', paperSize: 9, fitToWidth: 1, fitToHeight: 0, horizontalDpi: 300, verticalDpi: 300, blackAndWhite: true }; sheet['!margins'] = { left: EXCEL_MARGIN_INCH, right: EXCEL_MARGIN_INCH, top: EXCEL_MARGIN_INCH, bottom: EXCEL_MARGIN_INCH, header: 0, footer: 0 }; sheet['!rowBreaks'] = pageBreakRows.map((row) => ({ id: row })); sections.forEach(({ titleRow, infoRow, headerRow, firstServiceRow, lastServiceRow, spacerRow, summaryRow }) => { sheet['!merges'] = [...(sheet['!merges'] || []), { s: { r: titleRow, c: 0 }, e: { r: titleRow, c: columnCount - 1 } }, { s: { r: infoRow, c: 0 }, e: { r: infoRow, c: columnCount - 1 } }, { s: { r: summaryRow, c: 0 }, e: { r: summaryRow, c: columnCount - 1 } }]; setCenteredRange(sheet, 0, columnCount - 1, titleRow, 12, true); setCenteredRange(sheet, 0, columnCount - 1, infoRow, 12); setCenteredRange(sheet, 0, columnCount - 1, headerRow, 12, true); for (let row = firstServiceRow; row <= lastServiceRow; row += 1) setCenteredRange(sheet, 0, columnCount - 1, row, 12); if (spacerRow !== null) setCenteredRange(sheet, 0, columnCount - 1, spacerRow, 12); setCenteredRange(sheet, 0, columnCount - 1, summaryRow, 15, true); }); sheet['!printArea'] = `A1:${XLSX.utils.encode_col(columnCount - 1)}${rows.length}`; const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, 'لیست کارکرد'); const bytes = XLSX.write(book, { bookType: 'xlsx', type: 'array', compression: true }); return [new File([bytes], outputFileName('xlsx'), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })]; };
  const buildImages = async (): Promise<File[]> => { await document.fonts.ready; const groups = splitReportPages(rowsForReport); const files: File[] = []; const meta = reportMetaValues(); const totalWeight = selectedPrintColumns.reduce((sum, column) => sum + column.width, 0); if (!totalWeight) throw new Error('ستونی برای گزارش انتخاب نشده است.'); const canvasWidth = 2480; const canvasHeight = 1754; const pxPerMm = canvasWidth / A4_LANDSCAPE_WIDTH_MM; const sideMargin = Math.round(REPORT_MARGIN_MM * pxPerMm); const pageMargin = sideMargin; const tableWidth = canvasWidth - sideMargin * 2; const tableFontSize = 35; const specificationHeight = 145; const workTop = pageMargin + specificationHeight; const tableHeaderHeight = 68; const summaryHeight = 100; const summaryTop = canvasHeight - pageMargin - summaryHeight; const serviceAreaHeight = summaryTop - workTop - tableHeaderHeight; for (let pageIndex = 0; pageIndex < groups.length; pageIndex += 1) { const pageItems = groups[pageIndex]; const canvas = document.createElement('canvas'); canvas.width = canvasWidth; canvas.height = canvasHeight; const context = canvas.getContext('2d'); if (!context) continue; const headerLabels = selectedPrintColumns.map((column) => column.key === 'serviceNumber' ? 'شماره' : column.label); const headerFontSize = 29; context.font = `bold ${headerFontSize}px Vazirmatn, sans-serif`; const minimumHeaderWidths = headerLabels.map((label) => Math.ceil(context.measureText(label).width) + 20); const minimumHeaderWidthTotal = minimumHeaderWidths.reduce((sum, width) => sum + width, 0); const remainingTableWidth = Math.max(0, tableWidth - minimumHeaderWidthTotal); const widths = minimumHeaderWidthTotal <= tableWidth ? selectedPrintColumns.map((column, index) => minimumHeaderWidths[index] + remainingTableWidth * column.width / totalWeight) : minimumHeaderWidths.map((width) => tableWidth * width / minimumHeaderWidthTotal); const fitCompleteTextFont = (text: string, font: string, maxWidth: number) => { const sizeMatch = font.match(/(\d+(?:\.\d+)?)px/); if (!sizeMatch) return font; const initialSize = Number(sizeMatch[1]); let fittedSize = initialSize; context.font = font; while (fittedSize > 14 && context.measureText(text).width > maxWidth) { fittedSize -= 1; context.font = font.replace(sizeMatch[0], `${fittedSize}px`); } return context.font; }; const centerText = (text: string, x: number, y: number, font: string, maxWidth: number) => { context.direction = 'rtl'; context.textAlign = 'center'; context.textBaseline = 'middle'; context.font = fitCompleteTextFont(text, font, maxWidth); context.fillStyle = '#000000'; context.fillText(text, x, y, Math.max(1, maxWidth)); }; const centerHeaderText = (text: string, x: number, y: number, maxWidth: number) => { context.direction = 'rtl'; context.textAlign = 'center'; context.textBaseline = 'middle'; context.fillStyle = '#ffffff'; context.font = `bold ${headerFontSize}px Vazirmatn, sans-serif`; context.fillText(text, x, y, Math.max(16, maxWidth - 12)); }; const outlinedBox = (x: number, y: number, width: number, height: number, lineWidth = 2) => { context.fillStyle = '#ffffff'; context.fillRect(x, y, width, height); context.strokeStyle = '#000000'; context.lineWidth = lineWidth; context.strokeRect(x, y, width, height); }; context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height); outlinedBox(sideMargin, pageMargin, tableWidth, specificationHeight, 2); centerText('لیست کارکرد', canvasWidth / 2, pageMargin + 35, 'bold 35px Vazirmatn, sans-serif', tableWidth - 24); const infoTop = pageMargin + 65; const infoHeight = specificationHeight - 65; const infoWidth = tableWidth / meta.length; meta.forEach((value, index) => { const right = canvasWidth - sideMargin - index * infoWidth; outlinedBox(right - infoWidth, infoTop, infoWidth, infoHeight, 1.5); centerText(value, right - infoWidth / 2, infoTop + infoHeight / 2, '35px Vazirmatn, sans-serif', infoWidth - 18); }); context.strokeStyle = '#000000'; context.lineWidth = 4; context.beginPath(); context.moveTo(sideMargin, workTop); context.lineTo(canvasWidth - sideMargin, workTop); context.stroke(); let right = canvasWidth - sideMargin; selectedPrintColumns.forEach((column, index) => { context.fillStyle = '#4b5563'; context.fillRect(right - widths[index], workTop, widths[index], tableHeaderHeight); context.strokeStyle = '#000000'; context.lineWidth = 2; context.strokeRect(right - widths[index], workTop, widths[index], tableHeaderHeight); const headerLabel = column.key === 'serviceNumber' ? 'شماره' : column.label; centerHeaderText(headerLabel, right - widths[index] / 2, workTop + tableHeaderHeight / 2, widths[index]); right -= widths[index]; }); const rowHeight = Math.min(90, serviceAreaHeight / Math.max(pageItems.length, 1)); const imageRows = pageItems.map((row, rowIndex) => selectedPrintColumns.map((column) => column.key === 'date' ? printMonthDay(row.date) : reportCellValue(row, column.key, pageIndex * SERVICES_PER_REPORT_PAGE + rowIndex))); imageRows.forEach((row, rowIndex) => { right = canvasWidth - sideMargin; const y = workTop + tableHeaderHeight + rowIndex * rowHeight; row.forEach((value, columnIndex) => { outlinedBox(right - widths[columnIndex], y, widths[columnIndex], rowHeight, 1.25); if (value) centerText(value, right - widths[columnIndex] / 2, y + rowHeight / 2, `${tableFontSize}px Vazirmatn, sans-serif`, widths[columnIndex] - 14); right -= widths[columnIndex]; }); }); context.strokeStyle = '#000000'; context.lineWidth = 2; context.strokeRect(sideMargin, workTop, tableWidth, summaryTop - workTop); outlinedBox(sideMargin, summaryTop, tableWidth, summaryHeight, 2.5); const summary = getStats(reportItems, reportLeaves); const summaryItems = [{ title: 'تعداد سرویس: ', amount: toFa(summary.count) }, { title: 'تعداد مرخصی: ', amount: toFa(summary.leaveCount) }, { title: 'جمع کل ساعت کار: ', amount: summary.work }, { title: 'زیر استراحت: ', amount: summary.rest }]; const summaryFont = 'bold 44px Vazirmatn, sans-serif'; context.font = summaryFont; const amountWidth = context.measureText('۰۰۰۰۰۰۰۰۰').width; const summaryGap = 28; const summaryItemWidth = (tableWidth - summaryGap * (summaryItems.length - 1)) / summaryItems.length; summaryItems.forEach(({ title, amount }, index) => { const itemRight = canvasWidth - sideMargin - index * (summaryItemWidth + summaryGap); const titleWidth = summaryItemWidth - amountWidth - 12; const middleY = summaryTop + summaryHeight / 2; context.font = fitCompleteTextFont(title, summaryFont, titleWidth); const renderedTitleWidth = Math.min(context.measureText(title).width, titleWidth); centerText(title, itemRight - titleWidth / 2, middleY, summaryFont, titleWidth); if (manualPrintSummary) { context.direction = 'rtl'; context.textAlign = 'right'; context.textBaseline = 'middle'; context.font = summaryFont; context.fillStyle = '#000000'; context.fillText(amount, itemRight - titleWidth / 2 - renderedTitleWidth / 2, middleY, amountWidth); } }); const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 1)); if (blob) files.push(new File([blob], outputFileName('jpg', pageIndex + 1), { type: 'image/jpeg' })); } return files; };
  const buildPdf = async (): Promise<File[]> => { const images = await buildImages(); if (!images.length) throw new Error('تصویر گزارش ساخته نشد.'); const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true }); for (let index = 0; index < images.length; index += 1) { if (index) pdf.addPage('a4', 'landscape'); const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(images[index]); }); pdf.addImage(dataUrl, 'JPEG', 0, 0, A4_LANDSCAPE_WIDTH_MM, A4_LANDSCAPE_HEIGHT_MM, undefined, 'FAST'); } return [new File([pdf.output('arraybuffer')], outputFileName('pdf'), { type: 'application/pdf' })]; };
  const chooseDate = (value: string) => { setServiceField(dateTarget, value); setModal(null); }; const chooseReportDate = (value: string) => { setReportInfo((current) => ({ ...current, [reportDateTarget]: value })); setModal(null); };
  const outputOptions: Array<{ kind: OutputKind; label: string; icon: React.ReactNode; testId: string }> = [{ kind: 'excel', label: 'فایل اکسل', icon: <FileSpreadsheet className="h-5 w-5" />, testId: 'excel' }, { kind: 'pdf', label: 'فایل پی‌دی‌اف', icon: <FileText className="h-5 w-5" />, testId: 'pdf' }, { kind: 'jpg', label: 'تصویر گزارش', icon: <FileImage className="h-5 w-5" />, testId: 'jpg' }];
  return <main dir="rtl" className="min-h-screen overflow-x-hidden bg-[#f3f7fc] text-slate-800"><div className="mx-auto w-full max-w-3xl px-4 pb-28 pt-5 sm:px-6 lg:px-8">
    {page === 'home' && <section className="home-shell pb-5"><header className="home-hero relative mb-5 overflow-hidden rounded-[28px] border border-white/80 bg-[#eaf2fc] px-5 py-5 shadow-sm"><TrainFront className="pointer-events-none absolute -left-3 -top-6 h-36 w-36 rotate-[-8deg] text-blue-900/[.045]" /><div className="relative flex items-center gap-3"><div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-blue-700 text-white shadow-lg shadow-blue-200"><img src="https://s3.thr3.sotoon.ir/app-builder/owner-assets/ab16a2ba-993c-4255-8712-e24fb50e2f75/b9337e22-ef79-48b1-9cc1-9193c68273cc.png" alt="لوگوی سیربوک" className="h-full w-full rounded-2xl object-cover" /></div><div className="min-w-0"><h1 data-testid="home-title" className="text-2xl font-black text-slate-900">سیربوک</h1><p className="mt-0.5 text-sm font-medium text-slate-500">دفتر همراه سیر لکوموتیوران</p></div></div></header><div className="space-y-4"><Card className="p-0"><div className="flex min-h-20 items-stretch"><div className="flex min-w-0 flex-1 flex-col justify-center px-4 py-2 text-right"><p className="text-xs font-extrabold text-slate-500">امروز</p><p data-testid="today-weekday" className="mt-0.5 text-lg font-black text-slate-900">{todayLabel.weekday}</p></div><div data-testid="today-jalali-date" className="flex w-24 shrink-0 flex-col items-center justify-center rounded-l-[23px] bg-blue-700 px-2 py-2 text-white"><p className="text-2xl font-black leading-none">{todayLabel.day}</p><p className="mt-1 text-xs font-extrabold">{todayLabel.month}</p></div></div></Card><button type="button" data-testid="new-home" onClick={() => { setMonthAction('new'); setPage('months'); }} className="home-main-action group relative flex min-h-40 w-full overflow-hidden rounded-[28px] bg-[#112764] text-right text-white shadow-xl shadow-blue-200/70 transition hover:-translate-y-0.5 hover:shadow-2xl active:scale-[.985]"><div className="relative z-10 flex min-w-0 flex-1 flex-col justify-center px-5 py-6"><span className="mb-3 grid h-10 w-10 place-items-center rounded-2xl bg-white/15"><Plus className="h-6 w-6" /></span><b className="block text-xl font-black">ثبت کارکرد جدید</b><span className="mt-1 block text-sm font-medium text-blue-100">افزودن سرویس</span></div><div className="pilot-case-illustration relative flex w-40 shrink-0 items-center justify-center self-stretch overflow-hidden bg-[#e5e7eb] p-3 min-[420px]:w-48"><PersistentImage src="https://s3.thr3.sotoon.ir/app-builder/owner-assets/ab16a2ba-993c-4255-8712-e24fb50e2f75/3ad579be-00f7-4e59-b9c3-dddf809e50ef.png" alt="کیف چرخ‌دار" className="flex h-full w-full scale-[1.1] items-center justify-center object-contain drop-shadow-xl transition-transform duration-200 group-hover:scale-[1.13]" fallback={<Archive className="h-16 w-16 text-blue-950" />} /></div></button><div className="grid grid-cols-1 items-start gap-3 min-[520px]:grid-cols-2"><div className="space-y-3"><button type="button" data-testid="edit-home" onClick={() => { setMonthAction('list'); setPage('months'); }} className="home-access-card"><span className="home-access-icon"><ClipboardList className="h-6 w-6" /></span><span className="min-w-0"><b className="block text-base font-black text-slate-900">سرویس‌های انجام شده</b><small className="mt-1 block text-sm text-slate-500">مشاهده و ویرایش سرویس‌ها</small></span><ChevronLeft className="me-auto h-5 w-5 shrink-0 text-slate-300" /></button><button type="button" data-testid="leave-home" onClick={() => { setLeaveMonthId(''); setLeaveDate(''); setEditingLeaveId(null); setPage('leave'); }} className="home-access-card"><span className="home-access-icon"><CalendarDays className="h-6 w-6" /></span><span className="min-w-0"><b className="block text-base font-black text-slate-900">ثبت مرخصی</b><small className="mt-1 block text-sm text-slate-500">مدیریت روزهای مرخصی</small></span><ChevronLeft className="me-auto h-5 w-5 shrink-0 text-slate-300" /></button><button type="button" data-testid="seer-home" onClick={() => setPage('seer')} className="home-access-card"><span className="home-access-icon"><Sparkles className="h-6 w-6" /></span><span className="min-w-0"><b className="block text-base font-black text-slate-900">دستیار سیر</b><small className="mt-1 block text-sm text-slate-500">برنامه غذایی و امکانات همراه</small></span><ChevronLeft className="me-auto h-5 w-5 shrink-0 text-slate-300" /></button></div><button type="button" data-testid="report-home" onClick={() => { openReport(); }} className="home-access-card"><span className="home-access-icon"><Printer className="h-6 w-6" /></span><span className="min-w-0"><b className="block text-base font-black text-slate-900">گزارش‌گیری</b><small className="mt-1 block text-sm text-slate-500">تنظیمات چاپ</small></span><ChevronLeft className="me-auto h-5 w-5 shrink-0 text-slate-300" /></button></div><button type="button" data-testid="backup-home" onClick={() => { setBackupMonthIds(store.months.map((month) => month.id)); setPage('backup'); }} className="home-access-card"><span className="home-access-icon"><Archive className="h-6 w-6" /></span><span className="min-w-0"><b className="block text-base font-black text-slate-900">پشتیبان</b><small className="mt-1 block text-sm text-slate-500">پشتیبان‌گیری و فراخوانی اطلاعات</small></span><ChevronLeft className="me-auto h-5 w-5 shrink-0 text-slate-300" /></button></div><button type="button" data-testid="creator-home" onClick={() => setPage('creator')} className="home-access-card mt-3"><span className="home-access-icon"><UserRound className="h-6 w-6" /></span><span className="min-w-0"><b className="block text-base font-black text-slate-900">سازنده</b><small className="mt-1 block text-sm text-slate-500">اطلاعات و راه ارتباطی</small></span><ChevronLeft className="me-auto h-5 w-5 shrink-0 text-slate-300" /></button></section>}
    {page === 'months' && <section><Header title="ماه‌های کارکرد" back={() => setPage('home')} /><Button testId="add-month" className="mb-5 w-full" onClick={() => { setActiveMonth(null); setMonthName(''); setModal('month'); }}><Plus className="inline h-5 w-5" /> ایجاد ماه کارکرد</Button><p className="mb-4 text-sm leading-7 text-slate-500">{monthAction === 'new' ? 'برای ثبت سرویس، ماه کارکرد را انتخاب کنید.' : 'برای مشاهده سرویس‌ها، ماه کارکرد را انتخاب کنید.'}</p><div className="space-y-3">{[...store.months].sort((a, b) => b.createdAt - a.createdAt || b.order - a.order).map((item) => <div key={item.id} className="month-card relative z-0 flex min-w-0 items-center gap-2 rounded-3xl border border-blue-100 bg-white p-2 shadow-sm focus-within:z-20"><button type="button" data-testid={`month-${item.id}`} onClick={() => openMonth(item)} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-2xl px-2 text-right font-black hover:bg-blue-50"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700"><CalendarDays className="h-5 w-5" /></span><span className="min-w-0 truncate">{item.name}</span><ChevronLeft className="me-auto shrink-0 text-slate-400" /></button><ActionMenu label={`گزینه‌های ماه ${item.name}`} testId={`month-menu-${item.id}`}><MenuButton testId={`rename-${item.id}`} onClick={() => { setActiveMonth(item); setMonthName(item.name); setModal('rename'); }}><Pencil className="h-4 w-4" /> ویرایش</MenuButton><MenuButton testId={`delete-month-${item.id}`} danger onClick={() => { setActiveMonth(item); setModal('delete-month'); }}><Trash2Icon /> حذف</MenuButton></ActionMenu></div>)}{!store.months.length && <Card className="py-12 text-center text-sm font-bold text-slate-500">هنوز ماه کارکردی ایجاد نشده است.</Card>}</div></section>}
    {page === 'leave' && <section><Header title="ثبت مرخصی" back={() => setPage('home')} /><div className="space-y-4"><Card><h2 className="mb-3 font-black">انتخاب ماه کارکرد</h2>{store.months.length ? <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{store.months.map((month) => <button key={month.id} type="button" data-testid={`leave-month-${month.id}`} onClick={() => { setLeaveMonthId(month.id); if (!editingLeaveId) setLeaveDate(''); }} className={`min-h-12 rounded-2xl border px-4 text-right font-bold ${leaveMonthId === month.id ? 'border-blue-700 bg-blue-700 text-white' : 'border-blue-100 bg-blue-50 text-blue-900 hover:bg-blue-100'}`}>{month.name}</button>)}</div> : <div><p className="mb-3 text-sm text-slate-500">هنوز ماهی ایجاد نشده است.</p><Button testId="leave-create-month" onClick={() => { setMonthAction('list'); setPage('months'); }}>ایجاد ماه کارکرد</Button></div>}</Card>{leaveMonthId && store.months.some((month) => month.id === leaveMonthId) && <><Card><h2 className="mb-3 font-black">{editingLeaveId ? 'ویرایش روز مرخصی (برای انتقال، ماه دیگری انتخاب کنید)' : 'افزودن روز مرخصی'}</h2><Label>تاریخ مرخصی</Label><Picker testId="leave-date" value={leaveDate} onClick={() => setModal('leave-date')} /><p className="mt-2 text-sm text-slate-500">برای هر روز یک تاریخ جداگانه ثبت کنید. هر روز معادل ۸ ساعت کارکرد ماهانه است.</p><div className="mt-4 flex flex-wrap gap-2"><Button testId="save-leave" onClick={saveLeave}>{editingLeaveId ? 'ذخیره تغییرات' : 'ثبت روز مرخصی'}</Button>{editingLeaveId && <Button testId="cancel-leave-edit" kind="soft" onClick={() => { setEditingLeaveId(null); setLeaveDate(''); }}>انصراف</Button>}</div></Card><Card><h2 className="mb-3 font-black">روزهای مرخصی ({toFa(monthLeaves.length)})</h2><div className="space-y-2">{monthLeaves.map((leave) => <div key={leave.id} className="flex flex-wrap items-center gap-2 rounded-2xl border border-blue-100 bg-blue-50 p-3"><span data-testid={`leave-item-${leave.id}`} className="flex min-w-0 flex-1 flex-col gap-1 font-bold"><span>{leave.date}</span><span>۸ ساعت</span></span><Button testId={`edit-leave-${leave.id}`} kind="soft" className="border border-blue-200" onClick={() => { setEditingLeaveId(leave.id); setLeaveDate(leave.date); }}>ویرایش</Button><Button testId={`delete-leave-${leave.id}`} kind="danger" onClick={() => { setPendingDeletion({ kind: 'leave', id: leave.id }); setModal('confirm-delete'); }}>حذف</Button></div>)}{!monthLeaves.length && <p className="text-sm text-slate-500">برای این ماه هنوز مرخصی ثبت نشده است.</p>}</div></Card><Stats value={getStats(store.services.filter((service) => service.monthId === leaveMonthId), monthLeaves)} listLayout /></>}</div></section>}
    {page === 'choose-service' && <section className="flex min-h-[calc(100dvh-9rem)] flex-col"><Header title="ثبت فعالیت" back={() => setPage(chooserFromList ? 'list' : 'months')} /><div className="flex flex-1 flex-col justify-center"><div className="space-y-3"><p className="mb-4 text-sm leading-7 text-slate-600">نوع فعالیت موردنظر را انتخاب کنید.</p><button type="button" data-testid="choose-passenger" onClick={() => { setForm(emptyService(monthId, nextServiceNumber)); setEditing(false); setPage('form'); }} className="home-access-card min-h-16 w-full"><span className="home-access-icon"><TrainFront className="h-6 w-6" /></span><span className="min-w-0"><b className="block text-base font-black text-slate-900">مسافری</b></span><ChevronLeft className="me-auto h-5 w-5 text-slate-300" /></button><button type="button" data-testid="choose-duty" onClick={() => { setForm({ ...emptyService(monthId, nextServiceNumber), kind: 'duty' }); setEditing(false); setPage('form'); }} className="home-access-card min-h-16 w-full"><span className="home-access-icon"><Clock3 className="h-6 w-6" /></span><span className="min-w-0"><b className="block text-base font-black text-slate-900">کشیک</b></span><ChevronLeft className="me-auto h-5 w-5 text-slate-300" /></button><button type="button" data-testid="choose-freight" disabled aria-disabled="true" className="home-access-card min-h-16 w-full cursor-not-allowed border border-blue-100 bg-blue-50/70"><span className="home-access-icon bg-blue-100 text-blue-400"><TrainFront className="h-6 w-6" /></span><span className="min-w-0"><b className="block text-base font-black text-slate-500">باری</b><small className="mt-0.5 block text-xs text-slate-400">در حال ساخت</small></span><ChevronLeft className="me-auto h-5 w-5 text-slate-300/70" /></button></div></div></section>}
    {page === 'form' && <section><Header title={form.kind === 'duty' ? (editing ? 'ویرایش کشیک' : 'ثبت کشیک') : (editing ? 'ویرایش سرویس' : 'ثبت سرویس جدید')} back={() => setPage(editing ? 'list' : 'choose-service')} /><div className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-blue-100 bg-blue-50 px-4 py-3"><div className="min-w-0"><p className="text-xs text-blue-600">ماه کارکرد</p><p className="truncate font-black text-blue-950">{selectedMonth?.name || '—'}</p></div><span className="rounded-xl bg-white px-3 py-2 text-xs font-black text-blue-800">{form.kind === 'duty' ? 'کشیک' : `سرویس شماره ${toFa(form.number)}`}</span></div><div className="space-y-4 pb-24"><Card><div className="mb-4 flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-2xl bg-blue-50 text-blue-700"><UserRound className="h-5 w-5" /></span><h2 className="font-black">مشخصات همراه</h2></div><div className="flex min-w-0 items-center gap-2"><div className="flex w-24 shrink-0 items-center gap-1 text-sm font-bold text-slate-700"><span>همکار</span><span className="rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] text-red-600">اجباری</span></div><input data-testid="colleague" value={form.colleague} onChange={(event) => setServiceField('colleague', event.target.value)} placeholder="نام همکار را وارد کنید" className="input min-w-0 flex-1" /></div></Card>{form.kind === 'duty' ? <Card><h2 className="mb-3 flex items-center gap-2 font-black"><span>نوع کشیک</span><span className="rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] text-red-600">اجباری</span></h2><div className="grid grid-cols-2 gap-2">{(['دپو', 'مانور'] as const).map((type) => <button key={type} type="button" data-testid={`duty-type-${type}`} onClick={() => setForm((current) => ({ ...current, dutyType: type }))} className={`min-h-12 rounded-xl border px-3 font-black ${form.dutyType === type ? 'border-blue-700 bg-blue-700 text-white' : 'border-blue-100 bg-blue-50 text-blue-900'}`}>{type}</button>)}</div><div className="mt-4 space-y-3"><div className="flex min-w-0 items-center gap-2"><div className="flex w-24 shrink-0 items-center gap-1 text-sm font-bold text-slate-700"><span>تاریخ شروع</span><span className="rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] text-red-600">اجباری</span></div><Picker testId="date-شروع" value={form.startDate} onClick={() => { setDateTarget('startDate'); setModal('date'); }} /></div><div className="flex min-w-0 items-center gap-2"><div className="flex w-24 shrink-0 items-center gap-1 text-sm font-bold text-slate-700"><span>ساعت شروع</span></div><Picker testId="time-شروع" value={form.startTime} onClick={() => { setTimeTarget('startTime'); setModal('time'); }} clock /></div><div className="flex min-w-0 items-center gap-2"><div className="flex w-24 shrink-0 items-center gap-1 text-sm font-bold text-slate-700"><span>تاریخ پایان</span></div><Picker testId="date-پایان" value={form.endDate} onClick={() => { setDateTarget('endDate'); setModal('date'); }} /></div><div className="flex min-w-0 items-center gap-2"><div className="flex w-24 shrink-0 items-center gap-1 text-sm font-bold text-slate-700"><span>ساعت پایان</span></div><Picker testId="time-پایان" value={form.endTime} onClick={() => { setTimeTarget('endTime'); setModal('time'); }} clock /></div></div></Card> : <><TripCard kind="رفت" date={form.startDate} code={form.startTrain} reserved={form.startReserved} reservedChange={(value) => setServiceField('startReserved', value)} time={form.startTime} dateClick={() => { setDateTarget('startDate'); setModal('date'); }} timeClick={() => { setTimeTarget('startTime'); setModal('time'); }} codeChange={(value) => setServiceField('startTrain', toFa(digitsOnly(value)))} /><TripCard kind="برگشت" date={form.endDate} code={form.endTrain} reserved={form.endReserved} reservedChange={(value) => setServiceField('endReserved', value)} time={form.endTime} dateClick={() => { setDateTarget('endDate'); setModal('date'); }} timeClick={() => { setTimeTarget('endTime'); setModal('time'); }} codeChange={(value) => setServiceField('endTrain', toFa(digitsOnly(value)))} /></>}<Card><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-black">جمع ساعت کار</h2><p className="mt-1 text-xs leading-6 text-slate-500">مقدار پیشنهادی را می‌توانید دستی اصلاح کنید.</p></div><Button testId="recalculate" kind="soft" onClick={() => setForm((current) => ({ ...current, workDuration: workDuration(current.startDate, current.startTime, current.endDate, current.endTime), manual: false }))}><RotateCcw className="inline h-4 w-4" /> محاسبه مجدد</Button></div><Picker testId="work-time" value={form.workDuration} clock onClick={() => { setTimeTarget('workDuration'); setModal('time'); }} placeholder="ثبت یا ویرایش جمع ساعت" /></Card><Card><Label>توضیحات</Label><textarea data-testid="notes" value={form.notes} onChange={(event) => setServiceField('notes', event.target.value)} className="input min-h-28" placeholder="توضیحات اختیاری سرویس" /></Card><div className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mx-auto w-full max-w-3xl px-4 sm:px-6 lg:px-8"><div className="rounded-[22px] bg-white/90 p-2 shadow-xl ring-1 ring-blue-100 backdrop-blur">{form.kind === 'passenger' ? <div className="grid grid-cols-2 items-start gap-2"><Button testId="save-service" className="w-full py-3" disabled={formVoiceBusy} onClick={saveService}><Check className="inline h-5 w-5" /> {editing ? 'ذخیره تغییرات سرویس' : 'ثبت سرویس'}</Button><PassengerVoiceMic onPatch={applyPassengerVoicePatch} onBusyChange={setFormVoiceBusy} /></div> : <Button testId="save-service" className="w-full py-3" onClick={saveService}><Check className="inline h-5 w-5" /> {editing ? 'ذخیره تغییرات سرویس' : 'ثبت سرویس'}</Button>}</div></div></div></section>}
    {page === 'list' && <section><Header title="سرویس‌های ثبت شده" back={() => setPage('months')} compact /><div className="mb-3 flex justify-center"><b className="inline-flex max-w-full items-center justify-center break-words rounded-xl bg-[#112764] px-5 py-2.5 text-center text-base font-black text-white">{selectedMonth?.name}</b></div><div className="relative mb-4"><Search className="pointer-events-none absolute right-3 top-3.5 h-5 w-5 text-slate-400" /><input data-testid="search" value={search} onChange={(event) => setSearch(event.target.value)} className="input ps-14" placeholder="جست‌وجو در تاریخ، همکار یا کد قطار" /></div><Stats value={getStats(filteredServices, store.leaves.filter((leave) => leave.monthId === monthId))} listLayout /><div className="my-5 flex flex-wrap items-center justify-between gap-3"><b>فهرست سرویس‌ها</b><Button testId="new-service" onClick={() => { setChooserFromList(true); setPage('choose-service'); }}><Plus className="inline h-4 w-4" /> ثبت سرویس جدید</Button></div><div className="space-y-4">{filteredServices.map((service) => <ServiceCard key={service.id} service={service} edit={() => { setForm(service); setEditing(true); setPage('form'); }} remove={() => { setServiceToDelete(service); setModal('delete-service'); }} />)}{!filteredServices.length && <Card className="py-12 text-center"><p className="text-sm font-bold text-slate-500">هنوز سرویسی ثبت نشده است.</p><Button testId="empty-new-service" className="mt-4" onClick={() => { setChooserFromList(true); setPage('choose-service'); }}><Plus className="inline h-4 w-4" /> ثبت سرویس جدید</Button></Card>}</div></section>}
    {page === 'report' && <section><Header title="گزارش خروجی" back={() => setPage('list')} /><div className="space-y-4"><Card><div className="mb-4"><h2 className="font-black">اطلاعات نمایشی گزارش</h2><p className="mt-1 text-xs leading-6 text-slate-500">این اطلاعات فقط در فایل خروجی نمایش داده می‌شوند و گزارش‌گیری را محدود نمی‌کنند.</p></div><div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><div className="min-w-0"><Label>نام و نام خانوادگی</Label><div className="flex min-w-0 items-center gap-1"><input data-testid="report-full-name" value={reportInfo.fullName} disabled={!!savedName} onChange={(event) => setReportInfo((current) => ({ ...current, fullName: event.target.value }))} className="input min-w-0 flex-1 disabled:bg-slate-100 disabled:text-slate-800 disabled:opacity-100" placeholder="نام و نام خانوادگی" /><button type="button" data-testid="add-report-name" aria-label="ذخیره نام و نام خانوادگی" onClick={() => saveReportField('fullName')} className="grid h-11 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 font-black text-emerald-700 hover:bg-emerald-100"><Save className="h-5 w-5" /></button><button type="button" data-testid="remove-report-name" aria-label="حذف نام و نام خانوادگی ذخیره‌شده" onClick={() => deleteReportField('fullName')} className="grid h-11 w-10 shrink-0 place-items-center rounded-xl bg-red-50 font-black text-red-700 hover:bg-red-100"><Trash2 className="h-5 w-5" /></button></div></div><div className="min-w-0"><Label>کد انحصاری</Label><div className="flex min-w-0 items-center gap-1"><input data-testid="report-personal-code" inputMode="numeric" value={reportInfo.personalCode} disabled={!!savedCode} onChange={(event) => setReportInfo((current) => ({ ...current, personalCode: toFa(digitsOnly(event.target.value)) }))} className="input min-w-0 flex-1 disabled:bg-slate-100 disabled:text-slate-800 disabled:opacity-100" placeholder="کد انحصاری" /><button type="button" data-testid="add-report-code" aria-label="ذخیره کد انحصاری" onClick={() => saveReportField('personalCode')} className="grid h-11 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 font-black text-emerald-700 hover:bg-emerald-100"><Save className="h-5 w-5" /></button><button type="button" data-testid="remove-report-code" aria-label="حذف کد انحصاری ذخیره‌شده" onClick={() => deleteReportField('personalCode')} className="grid h-11 w-10 shrink-0 place-items-center rounded-xl bg-red-50 font-black text-red-700 hover:bg-red-100"><Trash2 className="h-5 w-5" /></button></div></div><div className="min-w-0"><Label>تاریخ از</Label><Picker testId="report-from-date" value={reportInfo.fromDate} onClick={() => { setReportDateTarget('fromDate'); setModal('report-date'); }} placeholder="فقط برای نمایش در خروجی" /></div><div className="min-w-0"><Label>تا تاریخ</Label><Picker testId="report-to-date" value={reportInfo.toDate} onClick={() => { setReportDateTarget('toDate'); setModal('report-date'); }} placeholder="فقط برای نمایش در خروجی" /></div></div></Card><Card><button type="button" data-testid="open-print-settings" onClick={() => setModal('print-settings')} className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-blue-50 px-4 py-3 text-right text-blue-950 transition hover:bg-blue-100 active:scale-[.99]"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-700 text-white"><Settings2 className="h-5 w-5" /></span><span className="min-w-0 flex-1"><b className="block font-black">تنظیمات صفحه چاپ</b><small className="mt-0.5 block text-xs text-blue-700">{toFa(selectedPrintColumns.length)} ستون از {toFa(PRINT_COLUMNS.length)} ستون انتخاب شده</small></span><ChevronLeft className="h-5 w-5 shrink-0 text-blue-400" /></button></Card><Card><div className="mb-4"><h2 className="font-black">انتخاب خروجی و ماه کارکرد</h2><p className="mt-1 text-xs leading-6 text-slate-500">ابتدا نوع خروجی و سپس ماه موردنظر را انتخاب کنید.</p></div><p className="mb-2 text-sm font-extrabold text-slate-700">۱. نوع خروجی</p><div className="grid grid-cols-1 gap-2 min-[440px]:grid-cols-3">{outputOptions.map((option) => <button type="button" key={option.kind} data-testid={option.testId} onClick={() => setOutputKind(option.kind)} className={`flex min-h-12 items-center justify-center gap-2 rounded-2xl border px-3 text-sm font-extrabold transition active:scale-[.98] ${outputKind === option.kind ? 'border-blue-700 bg-blue-700 text-white shadow-lg shadow-blue-200' : 'border-blue-100 bg-blue-50 text-blue-800 hover:bg-blue-100'}`}>{option.icon}{option.label}</button>)}</div><p className="mb-2 mt-5 text-sm font-extrabold text-slate-700">۲. ماه کارکرد</p><div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{store.months.map((month) => <button key={month.id} type="button" data-testid={`output-month-${month.id}`} onClick={() => setReportMonthId(month.id)} className={`flex min-h-12 items-center gap-3 rounded-2xl border p-3 text-right font-black transition active:scale-[.99] ${reportMonthId === month.id ? 'border-blue-700 bg-blue-700 text-white shadow-lg shadow-blue-200' : 'border-blue-100 bg-white hover:bg-blue-50'}`}><CalendarDays className={`h-5 w-5 shrink-0 ${reportMonthId === month.id ? 'text-white' : 'text-blue-700'}`} /><span className="min-w-0 flex-1 truncate">{month.name}</span>{reportMonthId === month.id && <Check className="h-5 w-5 shrink-0" />}</button>)}</div>{!store.months.length && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-center text-sm font-bold text-amber-800">هنوز ماه کارکردی برای گرفتن خروجی وجود ندارد.</p>}{reportMonthId && !rowsForReport.length && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-center text-sm font-bold text-amber-800">برای این ماه سرویس یا مرخصی برای گزارش وجود ندارد.</p>}<Button testId="generate-output" disabled={outputBusy || !outputKind || !reportMonthId || !rowsForReport.length} className="mt-5 w-full py-3" onClick={startSelectedOutput}><Download className="inline h-5 w-5" /> {outputKind ? `ساخت ${outputOptions.find((option) => option.kind === outputKind)?.label}` : 'نوع خروجی را انتخاب کنید'}</Button></Card>{reportMonthId && <Stats value={getStats(reportItems, reportLeaves)} listLayout />}</div></section>}
    {page === 'backup' && <section><Header title="پشتیبان" back={() => setPage('home')} /><div className="space-y-4"><Card><div className="mb-4 flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-blue-50 text-blue-700"><ShieldCheck className="h-6 w-6" /></span><div><h2 className="font-black">پشتیبان‌گیری</h2><div className="mt-3"><LocalDataWarning /></div><p className="mt-3 text-sm leading-7 text-slate-500">ماه‌هایی را انتخاب کنید که باید با تمام سرویس‌ها و جزئیاتشان در فایل پشتیبان قرار بگیرند.</p></div></div><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><b className="text-sm">انتخاب ماه برای پشتیبان‌گیری</b><button type="button" data-testid="backup-select-all" onClick={() => setBackupMonthIds(backupMonthIds.length === store.months.length ? [] : store.months.map((month) => month.id))} className="min-h-11 rounded-xl bg-blue-50 px-3 text-sm font-black text-blue-800 hover:bg-blue-100">{backupMonthIds.length === store.months.length && store.months.length ? 'حذف انتخاب همه' : 'انتخاب همه'}</button></div><div className="space-y-2">{store.months.map((month) => { const checked = backupMonthIds.includes(month.id); const count = store.services.filter((service) => service.monthId === month.id).length; return <label key={month.id} className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border px-3 py-2.5 transition ${checked ? 'border-blue-200 bg-blue-50' : 'border-slate-200 bg-white'}`}><input data-testid={`backup-month-${month.id}`} type="checkbox" checked={checked} onChange={() => setBackupMonthIds((current) => current.includes(month.id) ? current.filter((id) => id !== month.id) : [...current, month.id])} /><span className="min-w-0 flex-1"><b className="block truncate text-sm">{month.name}</b><small className="text-slate-500">{toFa(count)} سرویس</small></span>{checked && <Check className="h-5 w-5 text-blue-700" />}</label>; })}{!store.months.length && <p className="rounded-2xl bg-amber-50 p-4 text-center text-sm font-bold text-amber-800">هنوز ماهی برای پشتیبان‌گیری وجود ندارد.</p>}</div><Button testId="create-backup" disabled={!backupMonthIds.length} className="mt-5 w-full py-3" onClick={createBackup}><Download className="inline h-5 w-5" /> ایجاد فایل پشتیبان</Button></Card><Card><div className="flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-700"><Upload className="h-6 w-6" /></span><div><h2 className="font-black">فراخوانی</h2><p className="mt-1 text-sm leading-7 text-slate-500">فایل پشتیبان ثبت سرویس را از حافظه گوشی انتخاب کنید. فایل پیش از هر تغییری بررسی می‌شود.</p></div></div><input ref={backupInputRef} data-testid="backup-file-input" type="file" accept="application/json,.json" className="hidden" onChange={(event) => void chooseBackupFile(event.target.files?.[0])} /><Button testId="choose-backup-file" kind="soft" className="mt-5 w-full py-3" onClick={() => backupInputRef.current?.click()}><Upload className="inline h-5 w-5" /> انتخاب فایل پشتیبان</Button><p className="mt-3 text-xs leading-6 text-slate-500">اطلاعات فعلی بدون انتخاب و تأیید صریح شما حذف یا جایگزین نمی‌شوند.</p></Card></div></section>}
    {page === 'seer' && <section data-testid="seer-page"><Header title="دستیار سیر" back={() => setPage('home')} /><button type="button" data-testid="food-plan-open" onClick={() => setPage('food')} className="home-access-card"><span className="home-access-icon"><Utensils className="h-6 w-6" /></span><span className="min-w-0"><b className="block text-base font-black text-slate-900">برنامه غذایی</b></span><ChevronLeft className="me-auto h-5 w-5 shrink-0 text-slate-300" /></button><button type="button" data-testid="brake-open" onClick={() => setPage('brake')} className="home-access-card mt-3"><span className="home-access-icon"><BarChart3 className="h-6 w-6" /></span><span className="min-w-0"><b className="block text-base font-black text-slate-900">درصد ترمز قطار مسافری</b></span><ChevronLeft className="me-auto h-5 w-5 shrink-0 text-slate-300" /></button><button type="button" data-testid="siemens-cold-double-open" onClick={() => setPage('siemens-cold-double')} className="home-access-card mt-3"><span className="home-access-icon"><TrainFront className="h-6 w-6" /></span><span className="min-w-0"><b className="block text-base font-black text-slate-900">طریقه دوبله سرد لکوموتیو زیمنس</b></span><ChevronLeft className="me-auto h-5 w-5 shrink-0 text-slate-300" /></button><button type="button" data-testid="atc-middle-block-open" onClick={() => setPage('atc-middle-block')} className="home-access-card mt-3"><span className="home-access-icon"><svg aria-hidden="true" className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="2" width="12" height="20" rx="3" /><circle cx="12" cy="8" r="2" /><circle cx="12" cy="16" r="2" /></svg></span><span className="min-w-0"><b className="block text-base font-black text-slate-900">ATC – بلاک میانی</b></span><ChevronLeft className="me-auto h-5 w-5 shrink-0 text-slate-300" /></button></section>}
    {page === 'atc-middle-block' && <AtcMiddleBlock back={() => setPage('seer')} />}
    {page === 'siemens-cold-double' && <SiemensColdDouble back={() => setPage('seer')} />}
    {page === 'food' && <FoodPlan back={() => setPage('seer')} />}
    {page === 'brake' && <BrakePercentage back={() => setPage('seer')} />}
    {page === 'voice-assistant' && <VoiceAssistantErrorBoundary>{(store.months.length===0 ? <section className="rounded-3xl border border-amber-200 bg-amber-50 p-5 text-center"><p className="font-black text-amber-950">برای ثبت سرویس، ابتدا یک ماه کارکرد ایجاد کنید.</p><Button className="mt-4" onClick={()=>{setMonthAction('new');setPage('months');}}>ایجاد ماه کارکرد</Button></section> : <VoiceAssistantPage back={() => setPage('home')} monthId={store.months.slice().sort((a,b)=>b.createdAt-a.createdAt||b.order-a.order)[0].id} services={store.services.filter(item=>item.monthId===store.months.slice().sort((a,b)=>b.createdAt-a.createdAt||b.order-a.order)[0].id)} serviceNumber={Math.max(0,...store.services.filter(item=>item.monthId===store.months.slice().sort((a,b)=>b.createdAt-a.createdAt||b.order-a.order)[0].id).map(item=>item.number||0))+1} onComplete={(values) => { const activeId=store.months.slice().sort((a,b)=>b.createdAt-a.createdAt||b.order-a.order)[0].id; const number=Math.max(0,...store.services.filter(item=>item.monthId===activeId).map(item=>item.number||0))+1; setMonthId(activeId); setForm({ ...emptyService(activeId, number), ...values, workDuration: values.manual ? (values.workDuration || '') : workDuration(values.startDate || '', values.startTime || '', values.endDate || '', values.endTime || '') }); setEditing(false); setPage('form'); }} onSavePartial={(values) => { const activeId=store.months.slice().sort((a,b)=>b.createdAt-a.createdAt||b.order-a.order)[0].id; const number=Math.max(0,...store.services.filter(item=>item.monthId===activeId).map(item=>item.number||0))+1; const partial={...emptyService(activeId,number),...values,monthId:activeId,number,workDuration:values.manual?(values.workDuration||''):workDuration(values.startDate||'',values.startTime||'',values.endDate||'',values.endTime||''),manual:values.manual===true,belowRest:''} as Service; updateStore(current=>({...current,services:[...current.services,partial]})); setMonthId(activeId); setPage('list'); setNotice('سرویس شماره '+toFa(number)+' به‌صورت ناقص ثبت شد. بعداً می‌توانید آن را تکمیل کنید.','success'); }} onUpdateExisting={(values) => { updateStore(current=>({...current,services:current.services.map(item=>item.id===values.id?values:item)})); setMonthId(values.monthId); setPage('list'); setNotice('سرویس با موفقیت تکمیل و ویرایش شد.','success'); }} />)}</VoiceAssistantErrorBoundary>}
    {page === 'creator' && <section data-testid="creator-page"><Header title="سازنده" back={() => setPage('home')} /><Card className="py-8"><div className="text-center"><img src="https://s3.thr3.sotoon.ir/app-builder/owner-assets/ab16a2ba-993c-4255-8712-e24fb50e2f75/37241dda-590d-48ca-8246-47adde4d17bb.png" alt="لوگوی سیربوک" className="mx-auto mb-5 h-24 w-24 rounded-[30px] object-cover shadow-xl shadow-blue-200" /><h2 className="text-xl font-black">سجاد رجبی</h2><p className="mt-3 font-bold text-slate-600">لکوموتیوران سمنان</p></div><div data-testid="creator-guide" className="mx-auto mt-7 w-full max-w-xl space-y-5 break-words text-right text-sm leading-8 text-slate-700 sm:text-base"><p>همکار گرامی، سلام و احترام 🌱</p><p>از اینکه از برنامه سیربوک استفاده می‌کنید، بسیار خوشحالم. امیدوارم این برنامه بتواند در ثبت سرویس‌ها و تهیه گزارش کارکرد، همراه و کمک‌حال شما باشد.</p><LocalDataWarning /><p>لطفاً برای استفاده بهتر از برنامه، به نکات زیر توجه کنید:</p><div><h3 className="font-black text-[#112764]">۱. ثبت سرویس‌ها</h3><p className="mt-2">پیشنهاد می‌کنم اطلاعات سرویس را در دو نوبت ثبت کنید:</p><ul className="mt-2 list-disc space-y-2 ps-5"><li>هنگام شروع سرویس: قبل از حرکت، نام همکار، کد قطار رفت، تاریخ و ساعت را ثبت کنید.</li><li>پس از پایان سرویس: با استفاده از دکمه «ویرایش»، اطلاعات مربوط به قطار برگشت، تاریخ و ساعت پایان سرویس را تکمیل کنید.</li></ul><p className="mt-2">به این ترتیب اطلاعات سرویس شما کامل و دقیق ثبت خواهد شد.</p></div><div><h3 className="font-black text-[#112764]">۲. ثبت سرویس‌های رزرو</h3><p className="mt-2">در این نسخه، برای سرویس‌هایی که رزرو هستید، تیک مربوط به قطار رفت یا برگشت را انتخاب کنید و کد قطاری را که برای آن رزرو شده‌اید، در قسمت توضیحات بنویسید.</p></div><div><h3 className="font-black text-[#112764]">۳. ثبت مرخصی</h3><p className="mt-2">امکان ثبت مرخصی نیز به برنامه اضافه شده است.</p><p className="mt-2">برای ثبت مرخصی، وارد بخش «ثبت مرخصی» شوید، نوع مرخصی را انتخاب کنید و روزهایی را که مرخصی بوده‌اید، به‌صورت جداگانه ثبت کنید.</p><p className="mt-2">مرخصی‌های ثبت‌شده به‌صورت خودکار در برگه گزارش چاپی شما درج خواهند شد.</p></div><div><h3 className="font-black text-[#112764]">۴. ورود دستی اعداد جمع‌بندی چاپ</h3><p className="mt-2">گاهی ممکن است موعد تحویل برگه کارکرد فرا برسد، در حالی که هنوز آخرین سرویس شما به پایان نرسیده باشد.</p><p className="mt-2">در چنین شرایطی می‌توانید سرویس‌های انجام‌شده را از برنامه چاپ بگیرید و اطلاعات سرویس آخر را پس از پایان کار، به‌صورت دستی روی برگه بنویسید.</p><p className="mt-2">برای استفاده از این امکان، وارد بخش «تنظیمات چاپ» شوید و گزینه «نمایش اعداد جمع‌بندی چاپ» را غیرفعال کنید.</p></div><hr className="border-slate-200" /><p>از همراهی شما سپاسگزارم.</p><p>امیدوارم سیربوک بتواند کار ثبت و نگهداری سوابق سرویس را برای شما آسان‌تر کند.</p><p>با آرزوی سلامتی و سیر ایمن برای همه همکاران عزیز ❤️</p><div className="flex items-center justify-center" aria-label="راه‌های ارتباطی"><a data-testid="creator-eitaa" href="https://eitaa.com/sajadrajabi67" target="_blank" rel="noopener noreferrer" aria-label="ایتا" className="grid h-12 w-12 place-items-center rounded-xl transition hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"><img src="https://s3.thr3.sotoon.ir/app-builder/owner-assets/ab16a2ba-993c-4255-8712-e24fb50e2f75/6edd2d1b-29bd-40a7-85e4-dd2366dc9c91.png" alt="" className="h-9 w-9 object-contain" /></a></div></div><p data-testid="app-version" className="mt-6 text-center text-sm font-black text-blue-800">ویرایش برنامه: ۱.۰.۹</p></Card></section>}
  </div><BottomNavigation page={page} goHome={() => setPage('home')} goServices={() => { setMonthAction('list'); setPage('months'); }} goReport={() => { openReport(); }} goCreator={() => setPage('seer')} goVoiceAssistant={() => setPage('voice-assistant')} />{notice && <NoticeToast notice={notice} />}
  {(modal === 'month' || modal === 'rename') && <Modal title={modal === 'month' ? 'ایجاد ماه کارکرد' : 'تغییر نام ماه'} close={() => { setModal(null); setActiveMonth(null); }}><p className="mb-3 text-sm leading-7 text-slate-500">{modal === 'rename' ? 'آیا مطمئن هستید که می‌خواهید نام این ماه را تغییر دهید؟' : 'نام ماه کارکرد را وارد کنید.'}</p><input data-testid="month-name" value={monthName} onChange={(event) => setMonthName(event.target.value)} className="input" placeholder="شهریور تا مهر" /><div className="mt-4 flex flex-wrap gap-2"><Button testId="save-month" className="min-w-0 flex-1" onClick={saveMonth}>{modal === 'rename' ? 'بله، تغییر داده شود' : 'ثبت ماه'}</Button><Button kind="soft" onClick={() => { setModal(null); setActiveMonth(null); }}>انصراف</Button></div></Modal>}
  {modal === 'delete-month' && activeMonth && <Modal title="حذف ماه" close={() => { setModal(null); setActiveMonth(null); }}><p className="text-sm leading-7">{store.services.some((item) => item.monthId === activeMonth.id) ? 'این ماه دارای سرویس‌های ثبت‌شده است. با حذف ماه، تمام سرویس‌های مربوط به آن نیز حذف خواهند شد. آیا مطمئن هستید؟' : 'آیا مطمئن هستید که می‌خواهید این ماه را حذف کنید؟'}</p><div className="mt-5 flex flex-wrap gap-2"><Button testId="confirm-month-delete" kind="danger" className="min-w-0 flex-1" onClick={() => { updateStore((current) => ({ months: current.months.filter((item) => item.id !== activeMonth.id), services: current.services.filter((item) => item.monthId !== activeMonth.id), leaves: current.leaves.filter((item) => item.monthId !== activeMonth.id) })); setModal(null); setActiveMonth(null); setNotice('ماه و سرویس‌های مربوط به آن حذف شدند.'); }}><Trash2Icon /> {store.services.some((item) => item.monthId === activeMonth.id) ? 'بله، ماه و سرویس‌ها حذف شوند' : 'بله، حذف شود'}</Button><Button kind="soft" onClick={() => { setModal(null); setActiveMonth(null); }}>انصراف</Button></div></Modal>}
  {modal === 'confirm-delete' && pendingDeletion && <Modal title={pendingDeletion.kind === 'leave' ? 'حذف مرخصی' : pendingDeletion.field === 'fullName' ? 'حذف نام و نام خانوادگی' : 'حذف کد انحصاری'} close={() => { setModal(null); setPendingDeletion(null); }}><p className="text-sm leading-7">{pendingDeletion.kind === 'leave' ? 'آیا مطمئن هستید که می‌خواهید این روز مرخصی را حذف کنید؟' : pendingDeletion.field === 'fullName' ? 'آیا مطمئن هستید که می‌خواهید نام و نام خانوادگی ذخیره‌شده را حذف کنید؟' : 'آیا مطمئن هستید که می‌خواهید کد انحصاری ذخیره‌شده را حذف کنید؟'}</p><div className="mt-5 flex flex-wrap gap-2"><Button testId="confirm-delete" kind="danger" className="min-w-0 flex-1" onClick={confirmPendingDeletion}><Trash2Icon /> حذف</Button><Button testId="cancel-delete" kind="soft" onClick={() => { setModal(null); setPendingDeletion(null); }}>انصراف</Button></div></Modal>}
  {modal === 'delete-service' && serviceToDelete && <Modal title="حذف سرویس" close={() => { setModal(null); setServiceToDelete(null); }}><p className="text-sm leading-7">آیا مطمئن هستید که می‌خواهید سرویس شماره {toFa(serviceToDelete.number)} را حذف کنید؟ پس از حذف، زیر استراحت سرویس‌های وابسته دوباره محاسبه می‌شود.</p><div className="mt-5 flex flex-wrap gap-2"><Button testId="confirm-service-delete" kind="danger" className="min-w-0 flex-1" onClick={confirmServiceDelete}><Trash2Icon /> بله، حذف شود</Button><Button kind="soft" onClick={() => { setModal(null); setServiceToDelete(null); }}>انصراف</Button></div></Modal>}
  {modal === 'date' && <DatePicker initial={form[dateTarget]} choose={chooseDate} close={() => setModal(null)} />}{modal === 'leave-date' && <DatePicker initial={leaveDate} choose={(value) => { setLeaveDate(value); setModal(null); }} close={() => setModal(null)} />}{modal === 'report-date' && <DatePicker initial={reportInfo[reportDateTarget]} choose={chooseReportDate} close={() => setModal(null)} />}{modal === 'time' && <TimePicker initial={form[timeTarget]} allowLong={timeTarget === 'workDuration'} choose={(value) => { if (timeTarget === 'workDuration') setForm((current) => ({ ...current, workDuration: value, manual: true })); else setServiceField(timeTarget, value); setModal(null); }} onInvalid={() => setNotice('زمان وارد شده صحیح نیست، لطفاً مجدداً بررسی کنید.', 'error')} close={() => setModal(null)} />}
  {modal === 'print-settings' && <Modal title="تنظیمات صفحه چاپ" close={() => setModal(null)}><p className="mb-3 text-sm leading-7 text-slate-500">ستون‌هایی را انتخاب کنید که باید در PDF، اکسل و تصویر گزارش نمایش داده شوند.</p><div className="mb-4 rounded-2xl bg-blue-50 px-4 py-3 text-center text-xs font-bold leading-6 text-blue-900">A4 افقی • حاشیه چپ و راست ۰٫۵ سانتی‌متر • حداکثر ۲۵ سرویس در هر صفحه • سیاه‌وسفید</div><div className="mb-4 grid grid-cols-2 gap-2"><Button testId="select-all-print-columns" kind="soft" onClick={() => setPrintColumns(DEFAULT_PRINT_COLUMNS)}>انتخاب همه</Button><Button testId="clear-print-columns" kind="soft" onClick={() => setPrintColumns([])}>حذف انتخاب همه</Button></div><div className="space-y-2">{PRINT_COLUMNS.map((column) => { const checked = printColumns.includes(column.key); return <label key={column.key} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border px-3 py-2.5 transition ${checked ? 'border-blue-200 bg-blue-50 text-blue-950' : 'border-slate-200 bg-white text-slate-600'}`}><input data-testid={`print-column-${column.key}`} type="checkbox" checked={checked} onChange={() => setPrintColumns((current) => current.includes(column.key) ? current.filter((key) => key !== column.key) : [...current, column.key])} /><span className="font-bold">{column.label}</span></label>; })}</div><label className="mt-4 flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border border-blue-200 bg-blue-50 px-3 py-2.5"><input data-testid="manual-print-summary" type="checkbox" checked={manualPrintSummary} onChange={(event) => { const enabled = event.target.checked; try { localStorage.setItem(SHOW_PRINT_SUMMARY_KEY, String(enabled)); setManualPrintSummary(enabled); } catch { setNotice('ذخیره تنظیمات چاپ ممکن نشد.', 'error'); } }} /><span className="font-bold">نمایش اعداد در کادر پایین</span></label><Button testId="close-print-settings" className="mt-5 w-full" onClick={() => { setModal(null); setNotice('تنظیمات صفحه چاپ ذخیره شد.', 'success'); }}>ذخیره تنظیمات</Button></Modal>}
  {modal === 'restore-choice' && pendingBackup && <Modal title="فراخوانی اطلاعات پشتیبان" close={() => { setModal(null); setPendingBackup(null); }}><div className="rounded-2xl bg-blue-50 p-4"><p className="font-black text-blue-950">فایل معتبر است و آماده فراخوانی است.</p><p className="mt-2 text-sm leading-7 text-blue-800">این فایل شامل {toFa(pendingBackup.months.length)} ماه و {toFa(pendingBackup.months.reduce((sum, entry) => sum + entry.services.length, 0))} سرویس است. اطلاعات فعلی فقط با انتخاب «جایگزینی» تغییر می‌کنند.</p></div><div className="mt-4 space-y-2"><Button testId="restore-merge" className="w-full" onClick={() => restoreBackup('merge')}>افزودن اطلاعات جدید</Button><p className="px-2 text-xs leading-6 text-slate-500">ماه‌های جدید افزوده می‌شوند و سرویس‌های تکراری دوباره ساخته نمی‌شوند.</p><Button testId="restore-replace" kind="danger" className="w-full" onClick={() => restoreBackup('replace')}>جایگزینی ماه‌های موجود</Button><p className="px-2 text-xs leading-6 text-slate-500">فقط ماه‌های هم‌نام یا هم‌شناسه با نسخه داخل فایل جایگزین می‌شوند.</p><Button testId="restore-skip" kind="soft" className="w-full" onClick={() => restoreBackup('skip')}>صرف‌نظر از ماه‌های تکراری</Button><Button testId="restore-cancel" kind="soft" className="w-full" onClick={() => { setModal(null); setPendingBackup(null); }}>انصراف</Button></div></Modal>}
  {savedFileInfo && <Modal title="فایل با موفقیت ذخیره شد" close={closeSavedFileDialog}><div className="rounded-2xl bg-emerald-50 p-4 text-center"><CheckCircle2 className="mx-auto mb-2 h-9 w-9 text-emerald-700" /><p className="font-black text-emerald-900">فایل با موفقیت ذخیره شد</p><p className="mt-2 break-all text-sm font-bold text-emerald-800">{savedFileInfo.fileName}</p><p className="mt-2 text-xs leading-6 text-emerald-700">محل ذخیره: Download/سیربوک</p></div><div className="mt-4 flex gap-2"><Button className="min-w-0 flex-1" onClick={openSavedOutputFile}><FileText className="inline h-4 w-4" /> باز کردن فایل</Button><Button kind="soft" className="min-w-0 flex-1" onClick={closeSavedFileDialog}>بستن</Button></div></Modal>}
  </main>;
}
function Trash2Icon() { return <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v5M14 11v5" /></svg>; }
function NoticeToast({ notice }: { notice: Notice }) { const appearance: Record<NoticeKind, { box: string; icon: React.ReactNode }> = { success: { box: 'border-emerald-200 bg-emerald-50 text-emerald-950', icon: <CheckCircle2 className="h-6 w-6 text-emerald-600" /> }, error: { box: 'border-red-200 bg-red-50 text-red-950', icon: <AlertTriangle className="h-6 w-6 text-red-600" /> }, warning: { box: 'border-amber-200 bg-amber-50 text-amber-950', icon: <AlertTriangle className="h-6 w-6 text-amber-600" /> }, info: { box: 'border-blue-200 bg-blue-50 text-blue-950', icon: <Info className="h-6 w-6 text-blue-600" /> } }; const style = appearance[notice.kind]; return <div className="pointer-events-none fixed inset-x-0 top-0 z-[70] flex justify-center px-4 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-8"><div data-testid="notice" role="status" className={`notice-toast flex flex-col items-center justify-center gap-3 rounded-xl border px-5 py-5 text-center text-sm font-bold shadow-2xl ${style.box}`}>{style.icon}<p className="w-full min-w-0 text-center leading-7">{notice.message}</p></div></div>; }
function ServiceCard({ service, edit, remove }: { service: Service; edit: () => void; remove: () => void }) {
  const incomplete = isIncomplete(service);
  const tile = (label: string, value: string, icon: React.ReactNode, key: string) => <div key={key} className="min-w-0 rounded-xl bg-slate-50 p-3"><p className="flex items-center gap-1.5 text-xs text-slate-500"><span className="shrink-0 text-blue-700">{icon}</span><span className="truncate">{label}</span></p><p className="mt-1 break-words font-bold">{value || '—'}</p></div>;
  const belowRestTile = <div className="min-w-0 rounded-xl bg-blue-50 p-3"><p className="flex items-center gap-1.5 text-xs text-blue-700"><Clock3 className="h-4 w-4 shrink-0" /> زیر استراحت</p>{service.kind === 'duty' ? <p className="mt-1 font-black text-blue-950">۰۰:۰۰</p> : service.belowRest ? <p data-testid={`below-rest-${service.id}`} className="mt-1 font-black text-blue-950">{service.belowRest}</p> : <p className="mt-1 text-xs font-bold leading-6 text-amber-700">{REST_INCOMPLETE_MESSAGE}</p>}</div>;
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
      <div className="grid grid-cols-2 gap-3 text-sm">
        {tile('نوع کشیک', service.dutyType, <Clock3 className="h-4 w-4" />, 'duty-type')}
        {tile('همکار', service.colleague, <UserRound className="h-4 w-4" />, 'colleague')}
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
      <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
        {tile('تاریخ رفت', service.startDate, <CalendarDays className="h-4 w-4" />, 'start-date')}
        {tile('ساعت رفت', service.startTime, <Clock3 className="h-4 w-4" />, 'start-time')}
        {tile('قطار رفت', trainDisplay(service, 'start'), <TrainFront className="h-4 w-4" />, 'start-train')}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
        {tile('تاریخ برگشت', service.endDate, <CalendarDays className="h-4 w-4" />, 'end-date')}
        {tile('ساعت برگشت', service.endTime, <Clock3 className="h-4 w-4" />, 'end-time')}
        {tile('قطار برگشت', trainDisplay(service, 'end'), <TrainFront className="h-4 w-4" />, 'end-train')}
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
    {card('تعداد غذا', '—', <Utensils className="h-4 w-4" />, 'food-count', 'col-span-2')}
    {card('مجموع ساعت کار', value.work, <Clock3 className="h-4 w-4" />, 'total-work', 'col-span-3')}
    {card('مجموع زیر استراحت', value.rest, <TimerReset className="h-4 w-4" />, 'total-below-rest', 'col-span-3')}
  </div>;
  const data = [['تعداد سرویس‌ها', toFa(value.count), <FileText className="h-4 w-4" />], ['سرویس‌های ناقص', toFa(value.incomplete), <AlertTriangle className="h-4 w-4" />], ['تعداد مرخصی', toFa(value.leaveCount), <CalendarDays className="h-4 w-4" />], ['مجموع زیر استراحت', value.rest, <TimerReset className="h-4 w-4" />], ['مجموع ساعت کار', value.work, <Clock3 className="h-4 w-4" />]] as const;
  return <div className="grid grid-cols-2 gap-3">{data.map(([label, display, icon]) => <Card key={label} className={`min-w-0 p-3 ${label === 'مجموع ساعت کار' ? 'col-span-2' : ''}`}><p className="flex items-center gap-1.5 text-xs text-slate-500"><span className={label === 'سرویس‌های ناقص' && value.incomplete ? 'text-red-600' : 'text-blue-700'}>{icon}</span>{label}</p><p data-testid={label === 'مجموع ساعت کار' ? 'total-work' : label === 'تعداد مرخصی' ? 'leave-count' : undefined} className={`mt-2 break-words font-black ${label === 'سرویس‌های ناقص' && value.incomplete ? 'text-red-600' : ''}`}>{display}</p></Card>)}</div>;
}
function DatePicker({ initial, choose, close }: { initial: string; choose: (value: string) => void; close: () => void }) { const initialDate = parseJalaliDate(initial) || todayJalali(); const [year, setYear] = useState(initialDate.year); const [month, setMonth] = useState(initialDate.month); const [day, setDay] = useState(initialDate.day); const length = jalaliMonthLength(year, month); const offset = jalaliMonthStartOffset(year, month); const selectedDay = Math.min(day, length); const value = toFa(`${year}/${String(month).padStart(2, '0')}/${String(selectedDay).padStart(2, '0')}`); const moveMonth = (change: number) => { let nextMonth = month + change; let nextYear = year; if (nextMonth < 1) { nextMonth = 12; nextYear -= 1; } if (nextMonth > 12) { nextMonth = 1; nextYear += 1; } setMonth(nextMonth); setYear(nextYear); setDay((current) => Math.min(current, jalaliMonthLength(nextYear, nextMonth))); }; return <Modal title="انتخاب تاریخ شمسی" close={close}><div className="mb-3 rounded-2xl bg-blue-50 px-3 py-2 text-center"><p className="text-xs font-bold text-blue-600">تاریخ انتخاب‌شده</p><p data-testid="selected-date" className="mt-0.5 text-base font-black text-blue-950">{value}</p></div><div className="mb-3 grid grid-cols-[38px_minmax(0,1fr)_38px] items-center gap-2"><button type="button" data-testid="next-month" onClick={() => moveMonth(1)} className="grid h-9 w-9 place-items-center rounded-xl bg-slate-100"><ChevronRight className="h-4 w-4" /></button><b className="min-w-0 text-center text-sm">{MONTH_NAMES[month - 1]} {toFa(year)}</b><button type="button" data-testid="previous-month" onClick={() => moveMonth(-1)} className="grid h-9 w-9 place-items-center rounded-xl bg-slate-100"><ChevronLeft className="h-4 w-4" /></button></div><div className="calendar-grid grid grid-cols-7 gap-1">{['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'].map((name, index) => <span key={name} className={`pb-1 text-center text-xs font-black ${index === 6 ? 'text-red-500' : 'text-slate-400'}`}>{name}</span>)}{Array.from({ length: offset }, (_, index) => <span key={`empty-${index}`} />)}{Array.from({ length }, (_, index) => index + 1).map((item) => <button type="button" data-testid={`calendar-day-${item}`} key={item} onClick={() => setDay(item)} className={`grid aspect-square min-h-10 place-items-center rounded-lg text-xl font-bold transition ${item === selectedDay ? 'bg-blue-700 text-white shadow-md shadow-blue-200' : 'hover:bg-blue-50'}`}>{toFa(item)}</button>)}</div><div className="mt-4 flex gap-2"><Button testId="confirm-date" className="min-w-0 flex-1" onClick={() => choose(value)}>تأیید تاریخ</Button><Button kind="soft" onClick={close}>انصراف</Button></div></Modal>; }
function TimePicker({ initial, choose, close, allowLong, onInvalid }: { initial: string; choose: (value: string) => void; close: () => void; allowLong: boolean; onInvalid: () => void }) { const parts = toEnglishDigits(initial).split(':').map(digitsOnly); const [hour, setHour] = useState(parts[0] || ''); const [minute, setMinute] = useState(parts[1] || ''); const [activePart, setActivePart] = useState<'hour' | 'minute'>('hour'); const maxHourDigits = allowLong ? 3 : 2; const setPart = (part: 'hour' | 'minute', value: string) => { const maxLength = part === 'hour' ? maxHourDigits : 2; const digits = digitsOnly(value).slice(0, maxLength); if (part === 'minute') { if (digits.length === 1 && Number(digits) > 5) return; if (digits.length === 2 && Number(digits) > 59) return; setMinute(digits); return; } if (!allowLong) { if (digits.length === 1 && Number(digits) > 2) return; if (digits.length === 2 && Number(digits) > 23) return; } else if (digits.length === 3 && Number(digits) > 100) return; if (part === 'hour') setHour(digits); }; const hourNumber = Number(hour || 0); const minuteNumber = Number(minute || 0); const valid = allowLong ? minute.length > 0 && hour.length > 0 && minuteNumber <= 59 : hour.length > 0 && minute.length > 0 && hourNumber <= 23 && minuteNumber <= 59; const value = toFa(`${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`); return <Modal title={allowLong ? 'ثبت جمع ساعت' : 'ثبت زمان'} close={close}><p className="mb-4 text-center text-sm font-bold text-slate-500">ساعت را ۲۴ ساعته وارد کنید</p><div dir="ltr" className="mb-5 flex items-end justify-center gap-2"><input data-testid="hour-box" type="text" inputMode="numeric" autoComplete="off" maxLength={maxHourDigits} value={toFa(hour)} placeholder={allowLong ? '' : '۰۰'} onFocus={() => setActivePart('hour')} onChange={(event) => setPart('hour', event.target.value)} aria-label="ساعت" className={`min-w-0 flex-1 rounded-2xl border-2 p-3 text-center text-3xl font-bold ${activePart === 'hour' ? 'border-blue-700 bg-blue-50' : 'border-slate-200'}`} /><b className="pb-3 text-3xl">:</b><input data-testid="minute-box" type="text" inputMode="numeric" autoComplete="off" maxLength={2} value={toFa(minute)} placeholder={allowLong ? '' : '۰۰'} onFocus={() => setActivePart('minute')} onChange={(event) => setPart('minute', event.target.value)} aria-label="دقیقه" className={`min-w-0 flex-1 rounded-2xl border-2 p-3 text-center text-3xl font-bold ${activePart === 'minute' ? 'border-blue-700 bg-blue-50' : 'border-slate-200'}`} /></div><div className="mt-5 flex gap-2"><Button testId="confirm-time" disabled={!hour && !minute} className="min-w-0 flex-1" onClick={() => { if (valid) choose(value); else onInvalid(); }}>تأیید</Button><Button kind="soft" onClick={close}>انصراف</Button></div></Modal>; }
export default App;