export class HttpError extends Error {
  seats?: unknown;
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

export function errorResponse(e: unknown) {
  if (e instanceof HttpError) {
    return Response.json({ error: e.message, code: e.code, seats: e.seats }, { status: e.status });
  }
  console.error(e);
  return Response.json({ error: "Something went wrong" }, { status: 500 });
}
