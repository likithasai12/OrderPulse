import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaSql = fs.readFileSync(
  path.resolve(__dirname, '..', 'supabase', 'schema.sql'),
  'utf8'
);
const migrationSql = fs.readFileSync(
  path.resolve(__dirname, '..', 'supabase', 'migrations', '20261206_orderpulse_rpc_functions.sql'),
  'utf8'
);

test('schema.sql defines all three required tables and enables RLS on each', () => {
  assert.match(schemaSql, /CREATE TABLE IF NOT EXISTS public\.orders\b/i);
  assert.match(schemaSql, /CREATE TABLE IF NOT EXISTS public\.order_status_history\b/i);
  assert.match(schemaSql, /CREATE TABLE IF NOT EXISTS public\.admin_profiles\b/i);

  assert.match(schemaSql, /ALTER TABLE public\.orders ENABLE ROW LEVEL SECURITY/i);
  assert.match(schemaSql, /ALTER TABLE public\.order_status_history ENABLE ROW LEVEL SECURITY/i);
  assert.match(schemaSql, /ALTER TABLE public\.admin_profiles ENABLE ROW LEVEL SECURITY/i);

  assert.match(schemaSql, /REVOKE ALL ON public\.orders FROM anon/i);
  assert.match(schemaSql, /REVOKE ALL ON public\.order_status_history FROM anon/i);
  assert.match(schemaSql, /REVOKE ALL ON public\.admin_profiles FROM anon/i);
});

test('get_public_order_tracking hides sensitive customer_email and full shipping_address in schema and migration', () => {
  for (const sql of [schemaSql, migrationSql]) {
    const rpcMatch = sql.match(
      /CREATE OR REPLACE FUNCTION public\.get_public_order_tracking[\s\S]*?\$\$;/i
    );
    assert.ok(rpcMatch, 'get_public_order_tracking RPC should exist');
    const rpcBody = rpcMatch[0];

    assert.match(rpcBody, /\bp_order_id\b/);
    assert.match(rpcBody, /SECURITY DEFINER/i);
    assert.match(rpcBody, /mask_shipping_destination\(v_order\.shipping_address\)/i);
    assert.doesNotMatch(rpcBody, /customer_email/i);
    assert.doesNotMatch(rpcBody, /'shipping_address'/i);
    assert.doesNotMatch(rpcBody, /updated_by/i);
    assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.get_public_order_tracking\(TEXT\) TO anon, authenticated/i);
  }
});

test('admin_update_order_status enforces admin check, idempotency, and trigger preservation', () => {
  for (const sql of [schemaSql, migrationSql]) {
    const rpcMatch = sql.match(
      /CREATE OR REPLACE FUNCTION public\.admin_update_order_status[\s\S]*?\$\$;/i
    );
    assert.ok(rpcMatch, 'admin_update_order_status RPC should exist');
    const rpcBody = rpcMatch[0];

    for (const param of ['p_order_uuid', 'p_new_status', 'p_message', 'p_idempotency_key']) {
      assert.match(rpcBody, new RegExp(`\\b${param}\\b`));
    }

    assert.match(rpcBody, /public\.is_admin\(\)/i);
    assert.match(rpcBody, /FOR UPDATE/i);
    assert.match(rpcBody, /idempotency_key/i);
    assert.match(rpcBody, /duplicate_prevented/i);
    assert.match(rpcBody, /v_trigger_history/i);
    assert.match(sql, /REVOKE ALL ON FUNCTION public\.admin_update_order_status[\s\S]*FROM anon/i);
    assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.admin_update_order_status[\s\S]*TO authenticated/i);
  }
});

test('admin_create_order matches frontend signature, validates inputs, and preserves triggers', () => {
  for (const sql of [schemaSql, migrationSql]) {
    const rpcMatch = sql.match(
      /CREATE OR REPLACE FUNCTION public\.admin_create_order[\s\S]*?\$\$;/i
    );
    assert.ok(rpcMatch, 'admin_create_order RPC should exist');
    const rpcBody = rpcMatch[0];

    const expectedParams = [
      'p_order_id',
      'p_customer_name',
      'p_customer_email',
      'p_product_name',
      'p_quantity',
      'p_shipping_address',
      'p_total_amount',
      'p_product_image',
      'p_expected_delivery_date',
      'p_initial_status',
      'p_initial_message',
    ];
    for (const param of expectedParams) {
      assert.match(rpcBody, new RegExp(`\\b${param}\\b`));
    }

    assert.match(rpcBody, /public\.is_admin\(\)/i);
    assert.match(rpcBody, /Unsupported initial order status/i);
    assert.match(rpcBody, /SELECT \*[\s\S]*INTO v_history[\s\S]*FROM public\.order_status_history/i);
    assert.match(sql, /REVOKE ALL ON FUNCTION public\.admin_create_order[\s\S]*FROM anon/i);
    assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.admin_create_order[\s\S]*TO authenticated/i);
  }
});

test('migration is non-destructive and reloads PostgREST schema cache', () => {
  const executableSql = migrationSql.replace(/--.*$/gm, '');
  assert.doesNotMatch(executableSql, /\bDROP TABLE\b/i);
  assert.doesNotMatch(executableSql, /\bDROP TRIGGER\b/i);
  assert.doesNotMatch(executableSql, /\bTRUNCATE\b/i);
  assert.doesNotMatch(executableSql, /\bDELETE FROM\b/i);
  assert.match(executableSql, /ADD COLUMN IF NOT EXISTS idempotency_key TEXT/i);
  assert.match(executableSql, /NOTIFY pgrst,\s*'reload schema'/i);
});
