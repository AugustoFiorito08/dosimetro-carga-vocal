// Deployment settings of the app (odd/tasks/base-por-roles.md, T2; decision 2026-11-27: kept in
// the app, not typed on each device). The public key is meant to be in the page: what protects
// the data are the database rules (supabase/schema.sql). Never put a secret key here.
/** Version of the app, sent with every workday (package.json "version"). */
export const APP_VERSION = '0.9.0';

export const APP_CONFIG = Object.freeze({
  /** Supabase project of the study. */
  supabaseUrl: 'https://kokqkekchsbeztkpnctm.supabase.co',
  /** Its public key (Project Settings > API Keys: publishable or anon). Empty: sign-in disabled. */
  supabaseAnonKey: 'sb_publishable_OitLvfngVhGIYspCLwjOsg_x5FdIAxc',
});
