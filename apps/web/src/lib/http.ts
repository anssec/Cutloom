export function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

export function errorResponse(status: number, error: string, message?: string): Response {
  return Response.json(message ? { error, message } : { error }, { status });
}
