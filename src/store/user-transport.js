// Upload as the signed-in teacher (odd/tasks/base-por-roles.md, T3, S6): the workday goes to
// public.submit_workday and each frame part to public.submit_frames with her session, so the
// database checks who she is, her code, her school and her consent. Port of the sync service:
// send(payload) and sendFrames(part), rejecting
// with `permanent` true for what will never be accepted and false for what may succeed later.

/** A failed upload; `permanent` true when retrying can never succeed (the sync service stops). */
export class SyncTransportError extends Error {
  constructor(message, { status = null, code, permanent }) {
    super(message);
    this.name = 'SyncTransportError';
    this.status = status;
    this.code = code;
    this.permanent = permanent;
  }
}

/** Retry later: no connection, signed out, server trouble, too many requests, workday not yet in. */
function classify(error) {
  const status = error?.status;
  if (error?.code === 'network') return new SyncTransportError('no connection', { code: 'network', permanent: false });
  if (status === 401 || error?.code === 'expired') return new SyncTransportError('sign in again to send', { status: 401, code: 'signin', permanent: false });
  if (status === 425 || error?.pgCode === 'PT425') return new SyncTransportError('the workday has not arrived yet', { status, code: 'not_yet', permanent: false });
  if (status === 429) return new SyncTransportError('too many requests', { status, code: 'rate_limited', permanent: false });
  if (status === 408 || !status || status >= 500) return new SyncTransportError(String(error?.message ?? 'server error'), { status, code: 'server_error', permanent: false });
  if (status === 403) return new SyncTransportError(String(error?.message ?? 'forbidden'), { status, code: 'forbidden', permanent: true });
  return new SyncTransportError(String(error?.message ?? 'invalid'), { status, code: 'invalid', permanent: true });
}

/** @param {{ auth: { rest(path: string, init?: object): Promise<unknown> } }} deps */
export function createUserTransport({ auth }) {
  async function call(fn, payload) {
    try {
      await auth.rest(`rpc/${fn}`, { method: 'POST', body: { payload } });
    } catch (error) {
      throw classify(error);
    }
    return { accepted: true };
  }
  return {
    send: (payload) => call('submit_workday', payload),
    sendFrames: (part) => call('submit_frames', part),
  };
}
