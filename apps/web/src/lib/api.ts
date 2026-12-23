import { NextResponse } from 'next/server';

/**
 * Every API route returns JSON, including on failure. Next's default 500 page is HTML,
 * which made the UI show a useless "Could not delete this job." when the database was
 * not writable. This helper keeps failures machine-readable and actionable.
 */
export function jsonError(status: number, error: string, message: string): Response {
  return NextResponse.json({ error, message }, { status });
}

export function errorToResponse(error: unknown): Response {
  const raw = error instanceof Error ? error.message : String(error);
  if (/SQLITE_READONLY|attempt to write a readonly database|readonly database/i.test(raw)) {
    return jsonError(
      503,
      'storage_readonly',
      'The data directory is not writable by the app user. Fix permissions (sudo chown -R <user> <DATA_DIR>) and try again.',
    );
  }
  if (/SQLITE_BUSY|database is locked/i.test(raw)) {
    return jsonError(503, 'storage_busy', 'The database is busy. Please try again in a moment.');
  }
  if (/ENOSPC|no space left on device/i.test(raw)) {
    return jsonError(507, 'disk_full', 'The disk is full; free some space and try again.');
  }
  if (/EACCES|EPERM|permission denied/i.test(raw)) {
    return jsonError(500, 'permission_denied', 'The server could not access a required file or directory.');
  }
  console.error('[api] unhandled error', error);
  return jsonError(500, 'internal_error', 'Unexpected server error.');
}

type Handler<Args extends unknown[]> = (...args: Args) => Promise<Response> | Response;

/** Wrap a route handler so thrown errors become JSON responses instead of HTML 500s. */
export function withApiErrors<Args extends unknown[]>(handler: Handler<Args>): Handler<Args> {
  return async (...args: Args): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (error) {
      return errorToResponse(error);
    }
  };
}
