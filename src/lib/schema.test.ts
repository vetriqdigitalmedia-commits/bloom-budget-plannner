import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COLLECTION_SPECS, SINGLETON_SPECS, getSingleton, type SingletonKey } from './cloud';
import { buildDemoState } from './demo';
import { createEmptyState } from './state';
import type { CollectionKey } from '../types';

const schemaPath = resolve(process.cwd(), 'supabase', 'schema.sql');
const schemaSql = readFileSync(schemaPath, 'utf8');

/** Extracts the column names of a `create table ... public.<name> ( ... );` block. */
function tableColumns(sql: string, table: string): string[] {
  const pattern = new RegExp(`create table if not exists public\\.${table} \\(([\\s\\S]*?)\\n\\);`, 'i');
  const match = pattern.exec(sql);
  if (!match) return [];
  const columns: string[] = [];
  for (const rawLine of match[1].split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('--')) continue;
    const column = /^([a-z_][a-z0-9_]*)\s+/i.exec(line);
    if (!column) continue;
    const keyword = column[1].toLowerCase();
    if (['primary', 'unique', 'check', 'foreign', 'constraint'].includes(keyword)) continue;
    columns.push(column[1]);
  }
  return columns;
}

function tableBody(sql: string, table: string): string {
  const pattern = new RegExp(`create table if not exists public\\.${table} \\(([\\s\\S]*?)\\n\\);`, 'i');
  return pattern.exec(sql)?.[1] ?? '';
}

const demo = buildDemoState(createEmptyState(), { today: '2026-12-30', suffix: 'schema' });
const USER_ID = '00000000-0000-4000-8000-000000000001';
const SAMPLE_NOTIFICATION = {
  id: 'ntf-schema',
  kind: 'bill-today',
  title: 'Due today: Electricity',
  body: '₹1,850 is due today.',
  createdAt: '2026-12-30T09:00:00.000Z',
  read: false,
  page: 'bills',
  sourceId: 'bill-1',
  dedupeKey: 'bill:bill-1:2026-12-30:today',
  isDemo: true,
};

describe('Supabase schema matches the client cloud mappings', () => {
  it('defines every collection table with every column cloud.ts writes', () => {
    for (const [key, spec] of Object.entries(COLLECTION_SPECS) as [CollectionKey, (typeof COLLECTION_SPECS)[CollectionKey]][]) {
      const columns = tableColumns(schemaSql, spec.table);
      expect(columns.length, `${spec.table} should exist in supabase/schema.sql`).toBeGreaterThan(2);

      // Demo data seeds most collections; notifications are generated at runtime
      // from due reminders, so use a representative row for that collection.
      const demoItems = demo[key] as unknown as Record<string, unknown>[];
      const items = demoItems.length > 0 ? demoItems : [SAMPLE_NOTIFICATION];
      expect(items.length, `${key} should have a row for the column check`).toBeGreaterThan(0);
      for (const item of items) {
        const row = spec.toRow(item, USER_ID);
        for (const rowKey of Object.keys(row)) {
          expect(columns, `${spec.table}.${rowKey}`).toContain(rowKey);
        }
        // Round-trip through fromRow should not throw or lose the id.
        const mapped = spec.fromRow({ ...row });
        expect((mapped as { id: string }).id).toBe((item as { id: string }).id);
      }

      const body = tableBody(schemaSql, spec.table);
      expect(body, `${spec.table} primary key`).toMatch(/primary key \(user_id, id\)/i);
      expect(body, `${spec.table} owner cascade`).toMatch(/user_id uuid not null references auth\.users \(id\) on delete cascade/i);
    }
  });

  it('defines every singleton table with its primary key and all written columns', () => {
    for (const key of Object.keys(SINGLETON_SPECS) as SingletonKey[]) {
      const spec = SINGLETON_SPECS[key];
      const columns = tableColumns(schemaSql, spec.table);
      expect(columns.length, `${spec.table} should exist`).toBeGreaterThan(1);
      const entity = getSingleton(demo, key);
      const row = spec.toRow(entity as never, USER_ID);
      for (const rowKey of Object.keys(row)) {
        expect(columns, `${spec.table}.${rowKey}`).toContain(rowKey);
      }
      const body = tableBody(schemaSql, spec.table);
      expect(body, `${spec.table} primary key`).toMatch(/user_id uuid primary key references auth\.users \(id\) on delete cascade/i);
    }
  });

  it('defines push_subscriptions for the Web Push client flow', () => {
    const columns = tableColumns(schemaSql, 'push_subscriptions');
    for (const column of ['id', 'user_id', 'endpoint', 'p256dh', 'auth', 'user_agent', 'created_at', 'updated_at']) {
      expect(columns, `push_subscriptions.${column}`).toContain(column);
    }
    const body = tableBody(schemaSql, 'push_subscriptions');
    expect(body).toMatch(/endpoint text not null unique/i);
  });

  it('enables row-level security and owner-only policies for all 18 tables', () => {
    const tables = [
      ...Object.values(COLLECTION_SPECS).map((spec) => spec.table),
      ...Object.values(SINGLETON_SPECS).map((spec) => spec.table),
      'push_subscriptions',
    ];
    expect(new Set(tables).size).toBe(18);

    // RLS is switched on in a loop over this array literal.
    const rlsBlock = /owned text\[\] := array\[([\s\S]*?)\];/i.exec(schemaSql)?.[1] ?? '';
    const listedTables = [...rlsBlock.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
    for (const table of tables) {
      expect(listedTables, `${table} should have RLS enabled`).toContain(table);
    }

    // Every table gets select/insert/update/delete policies scoped to auth.uid().
    expect(schemaSql).toMatch(/for select to authenticated using \(\(select auth\.uid\(\)\) = user_id\)/i);
    expect(schemaSql).toMatch(/for insert to authenticated with check \(\(select auth\.uid\(\)\) = user_id\)/i);
    expect(schemaSql).toMatch(/for update to authenticated using \(\(select auth\.uid\(\)\) = user_id\) with check \(\(select auth\.uid\(\)\) = user_id\)/i);
    expect(schemaSql).toMatch(/for delete to authenticated using \(\(select auth\.uid\(\)\) = user_id\)/i);
    expect(schemaSql).toMatch(/alter table public\.%I enable row level security/i);
  });

  it('blocks anonymous access and keeps the auth bootstrap sealed', () => {
    expect(schemaSql).toMatch(/revoke all on public\.transactions[\s\S]*?from anon;/i);
    expect(schemaSql).toMatch(/grant select, insert, update, delete on public\.transactions[\s\S]*?to authenticated;/i);
    expect(schemaSql).toMatch(/grant all on public\.transactions[\s\S]*?to service_role;/i);
    expect(schemaSql).toMatch(/create or replace function public\.handle_new_user\(\)[\s\S]*?security definer/i);
    expect(schemaSql).toMatch(/revoke all on function public\.handle_new_user\(\) from public;/i);
    expect(schemaSql).toMatch(/create trigger on_auth_user_created[\s\S]*?after insert on auth\.users/i);
    // The browser-safe SQL must never contain a literal service-role key or secret.
    expect(schemaSql).not.toMatch(/eyJ[a-zA-Z0-9_-]{20,}/);
  });

  it('keeps the edge function candidate module free of Deno/Supabase runtime imports', () => {
    const candidatesPath = resolve(process.cwd(), 'supabase', 'functions', 'send-reminders', 'candidates.ts');
    const source = readFileSync(candidatesPath, 'utf8');
    expect(source).not.toMatch(/from ['"]npm:/);
    expect(source).not.toMatch(/Deno\./);
    const indexSource = readFileSync(resolve(process.cwd(), 'supabase', 'functions', 'send-reminders', 'index.ts'), 'utf8');
    expect(indexSource).toContain("from './candidates.ts'");
    expect(indexSource).toContain("from 'npm:web-push@3.6.7'");
    expect(indexSource).toContain("from 'npm:@supabase/supabase-js@2'");
    expect(indexSource).toMatch(/x-cron-secret/i);
    // Service-role credentials stay on the server: no VITE_ variables in the function.
    expect(indexSource).not.toMatch(/VITE_/);
  });
});
