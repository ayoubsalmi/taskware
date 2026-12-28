export class ApiClientError extends Error {
  code: string;
  status: number;
  details?: Array<{ path?: string; message: string; index?: number }>;

  constructor(
    code: string,
    message: string,
    status: number,
    details?: Array<{ path?: string; message: string; index?: number }>
  ) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  let json: {
    data?: T;
    error?: { code?: string; message?: string; details?: Array<{ path?: string; message: string; index?: number }> } | string;
  } = {};

  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      if (!res.ok) {
        throw new ApiClientError("HTTP_ERROR", `HTTP ${res.status}`, res.status);
      }
    }
  }

  if (!res.ok) {
    const errObj = json.error;
    if (errObj && typeof errObj === "object") {
      throw new ApiClientError(
        errObj.code || "REQUEST_FAILED",
        errObj.message || `HTTP ${res.status}`,
        res.status,
        errObj.details
      );
    }
    throw new ApiClientError(
      "REQUEST_FAILED",
      typeof errObj === "string" ? errObj : `HTTP ${res.status}`,
      res.status
    );
  }

  if ("data" in json) {
    return json.data as T;
  }
  return json as unknown as T;
}
