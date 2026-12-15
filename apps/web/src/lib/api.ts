export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

interface TrpcSuccess<T> {
  result?: {
    data?: T;
  };
}

interface TrpcErrorShape {
  error?: {
    message?: string;
  };
}

export async function trpcQuery<T>(
  procedure: string,
  input?: unknown,
): Promise<T> {
  const query =
    input !== undefined
      ? `?input=${encodeURIComponent(JSON.stringify(input))}`
      : "";
  const res = await fetch(`${API_URL}/trpc/${procedure}${query}`, {
    method: "GET",
    credentials: "include",
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as TrpcSuccess<T> &
    TrpcErrorShape;
  if (!res.ok || !body.result) {
    throw new Error(body.error?.message ?? `Request failed (${res.status})`);
  }
  return body.result.data as T;
}

export async function trpcMutation<T>(
  procedure: string,
  input?: unknown,
): Promise<T> {
  const res = await fetch(`${API_URL}/trpc/${procedure}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(input ?? {}),
  });
  const body = (await res.json().catch(() => ({}))) as TrpcSuccess<T> &
    TrpcErrorShape;
  if (!res.ok || !body.result) {
    throw new Error(body.error?.message ?? `Request failed (${res.status})`);
  }
  return body.result.data as T;
}

export async function uploadStudyFile(file: File): Promise<{
  documentId: string;
  filename: string;
  status: string;
}> {
  const form = new FormData();
  form.append("file", file);

  const res = await fetch(`${API_URL}/api/documents/upload`, {
    method: "POST",
    credentials: "include",
    body: form,
  });
  const body = (await res.json().catch(() => ({}))) as {
    documentId?: string;
    filename?: string;
    status?: string;
    error?: string;
  };
  if (!res.ok || !body.documentId) {
    throw new Error(body.error ?? `Upload failed (${res.status})`);
  }
  return {
    documentId: body.documentId,
    filename: body.filename ?? file.name,
    status: body.status ?? "pending",
  };
}
