// The teacher's consent kept in the database (odd/tasks/base-por-roles.md, T3, S6; table
// public.consents). The app shows the text of CONSENT_VERSION; ticking the box inserts an
// acceptance of that version, unticking it withdraws the active one. The database requires an
// active acceptance of the same version for every upload (public.has_current_consent).
import { CONSENT_VERSION } from './sync-settings.js';

/** The active acceptance of the current version among the teacher's rows, or null. */
export function activeConsent(rows) {
  return rows.find((r) => r.version === CONSENT_VERSION && !r.withdrawn_at) ?? null;
}

/** The teacher's acceptances and withdrawals, newest first (RLS returns only her own). */
export function loadConsents(auth) {
  return auth.rest('consents?select=version,accepted_at,withdrawn_at&order=accepted_at.desc');
}

export function acceptConsent(auth, participantId) {
  return auth.rest('consents', { method: 'POST', body: { participant_id: participantId, version: CONSENT_VERSION } });
}

export function withdrawConsent(auth, participantId, now = new Date()) {
  return auth.rest(`consents?participant_id=eq.${encodeURIComponent(participantId)}&withdrawn_at=is.null`, { method: 'PATCH', body: { withdrawn_at: now.toISOString() } });
}
