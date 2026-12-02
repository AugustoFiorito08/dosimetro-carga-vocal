// What is left of the per-device sync settings (odd/tasks/base-por-roles.md, T7). The upload now
// belongs to the signed-in teacher (src/ui/sync-panel.js): the url and the public key live in
// src/app-config.js and the consent in the database (src/store/consent-store.js). This module keeps
// the consent version the app shows, the secret-key check of the public key, the opt-in wrapper of
// the repository, and the removal of the settings that 0.9.0 kept on the device (with the upload
// token of the school, which must not linger).

/** Storage key of the 0.9.0 settings (url, public key, upload token, consent). */
export const LEGACY_SYNC_SETTINGS_KEY = 'dosimetro.sync';

/** Version of the consent text the app shows; the database requires the same one for uploads. */
export const CONSENT_VERSION = 'vd-consent-datos-v3';

/** Role claimed by a legacy JWT key, or null when the key is not a readable JWT. */
function jwtRole(key) {
  const parts = key.split('.');
  if (parts.length !== 3) return null;
  try {
    const json = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(json)?.role ?? null;
  } catch {
    return null;
  }
}

/** True for a Supabase secret key (new format or a service_role JWT): it bypasses RLS and never goes to a device. */
export const isSecretKey = (key) => key.startsWith('sb_secret_') || jwtRole(key) === 'service_role';

/** Removes the 0.9.0 settings from this device; true when there were some. */
export function forgetLegacySyncSettings(storage = globalThis.localStorage) {
  try {
    const had = storage?.getItem(LEGACY_SYNC_SETTINGS_KEY) !== null;
    storage?.removeItem(LEGACY_SYNC_SETTINGS_KEY);
    return had;
  } catch {
    return false; // storage unavailable: nothing was stored there
  }
}

/**
 * Same port as the workday repository. save() goes through the syncing repository (which
 * queues the send) only while isEnabled() is true; remove() and clear() always do, so
 * deleting a workday also cancels a send queued before the upload was turned off.
 */
export function createOptInRepository({ repository, syncingRepository, isEnabled }) {
  return {
    ...repository,
    save: (workday) => (isEnabled() ? syncingRepository.save(workday) : repository.save(workday)),
    remove: (id) => syncingRepository.remove(id),
    clear: () => syncingRepository.clear(),
  };
}
