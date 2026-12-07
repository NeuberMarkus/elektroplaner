export class ApiError extends Error {
  status: number;
  data: any;
  constructor(status: number, message: string, data: any) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request(method: string, url: string, body?: any, rawType?: string): Promise<any> {
  const headers: Record<string, string> = {};
  let payload: any;
  if (rawType) {
    headers['Content-Type'] = rawType;
    payload = body;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(url, { method, headers, body: payload, credentials: 'same-origin' });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new ApiError(res.status, data?.error || res.statusText || 'Fehler', data);
  return data;
}

export const api = {
  get: (url: string) => request('GET', url),
  post: (url: string, body?: any) => request('POST', url, body ?? {}),
  put: (url: string, body?: any) => request('PUT', url, body ?? {}),
  del: (url: string) => request('DELETE', url),
  upload: (url: string, blob: Blob | ArrayBuffer, type: string) => request('POST', url, blob, type),
  async buffer(url: string): Promise<ArrayBuffer> {
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) throw new ApiError(res.status, 'Datei konnte nicht geladen werden', null);
    return res.arrayBuffer();
  },
};
