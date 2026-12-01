export async function parseJsonResponse<T = Record<string, unknown>>(
  res: Response
): Promise<T> {
  const text = await res.text();
  const contentType = res.headers.get('content-type') || '';

  if (text.trim().startsWith('<') || !contentType.includes('application/json')) {
    try {
      return JSON.parse(text) as T;
    } catch {
      if (res.status === 413) {
        throw new Error('Media payload exceeded the server request limit.');
      }
      if (res.status === 429) {
        throw new Error('Too many requests from your IP address. Please wait a moment and try again.');
      }
      if (res.status === 504 || res.status === 502) {
        throw new Error('The server timed out while processing the request. Please try again.');
      }
      throw new Error(
        `Unexpected server response (HTTP ${res.status}). Please retry.`
      );
    }
  }

  try {
    return JSON.parse(text || '{}') as T;
  } catch {
    throw new Error(`Invalid response format from server (HTTP ${res.status}).`);
  }
}
