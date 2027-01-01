import type { BloomState } from '../types';
import { APP_VERSION, STATE_VERSION } from '../types';
import { todayISO } from './dates';
import { importLegacyData, parseLegacyData } from './legacy';
import {
  countRecords,
  createEmptyState,
  normalizeState,
  totalRecordCount,
  type RecordCounts,
} from './state';

export interface BloomBackup {
  app: 'bloom';
  kind: 'bloom-backup';
  version: number;
  appVersion: string;
  exportedAt: string;
  data: BloomState;
}

export function buildBackup(state: BloomState, now = new Date()): BloomBackup {
  return {
    app: 'bloom',
    kind: 'bloom-backup',
    version: STATE_VERSION,
    appVersion: APP_VERSION,
    exportedAt: now.toISOString(),
    data: state,
  };
}

export function serializeBackup(state: BloomState): string {
  return JSON.stringify(buildBackup(state), null, 2);
}

export function backupFilename(today = todayISO()): string {
  return `bloom-backup-${today}.json`;
}

export interface BackupSummary extends RecordCounts {
  policies: number;
  sipPlans: number;
  total: number;
  goals: number;
  accounts: number;
  hasEmergencyPlan: boolean;
  currency: string;
}

export function summarizeState(state: BloomState): BackupSummary {
  const counts = countRecords(state);
  return {
    ...counts,
    total: totalRecordCount(counts),
    hasEmergencyPlan: state.emergency.monthlyEssentialExpenses > 0 || state.emergency.openingBalance > 0,
    currency: state.settings.currency,
  };
}

export type RestoreParseResult =
  | { ok: true; state: BloomState; source: 'backup' | 'legacy'; exportedAt?: string }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parses a user-selected JSON file. Accepts Bloom v2 backups, raw Bloom state,
 * and exports from the original single-file Bloom demo (migrated safely).
 * Nothing is written here — the caller previews the result and asks first.
 */
export function parseBackupFile(text: string, today = todayISO()): RestoreParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "That file isn't valid JSON. Choose a Bloom backup (.json) and try again." };
  }
  if (!isRecord(parsed)) {
    return { ok: false, error: "That file doesn't look like a Bloom backup." };
  }

  // Wrapped v2 backup
  if (parsed.kind === 'bloom-backup' && isRecord(parsed.data)) {
    const state = normalizeState(parsed.data);
    if (totalRecordCount(countRecords(state)) === 0 && !state.emergency.monthlyEssentialExpenses) {
      return { ok: false, error: 'This backup is empty — there are no records to restore.' };
    }
    return {
      ok: true,
      state,
      source: 'backup',
      exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : undefined,
    };
  }

  // Raw v2 state (e.g. copied from the device store)
  const looksLikeState =
    isRecord(parsed.settings) &&
    (Array.isArray(parsed.transactions) || Array.isArray(parsed.budgets) || Array.isArray(parsed.accounts));
  if (looksLikeState) {
    const state = normalizeState(parsed);
    if (totalRecordCount(countRecords(state)) === 0 && !state.emergency.monthlyEssentialExpenses) {
      return { ok: false, error: 'This file is empty — there are no records to restore.' };
    }
    return { ok: true, state, source: 'backup' };
  }

  // Legacy single-file Bloom demo export
  const legacy = parseLegacyData(parsed);
  if (legacy) {
    const imported = importLegacyData(legacy, createEmptyState(), today);
    if (imported.added.total === 0 && !legacy.currency) {
      return { ok: false, error: 'This Bloom demo export is empty — there are no records to restore.' };
    }
    return { ok: true, state: imported.state, source: 'legacy' };
  }

  return {
    ok: false,
    error: "This file doesn't look like a Bloom backup. Export a fresh backup from Settings and try again.",
  };
}
