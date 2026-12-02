import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../contexts/AuthContext', () => ({
  getAccessToken: vi.fn(() => 'token'),
  getRefreshToken: vi.fn(() => null),
}));

import { ApiError, apiClient } from './api';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('ApiError', () => {
  const fetchMock = vi.fn<Parameters<typeof fetch>, ReturnType<typeof fetch>>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('exposes the HTTP status and keeps the server error message', async () => {
    fetchMock.mockResolvedValue(jsonResponse(404, { error: 'Project not found' }));

    const failure = await apiClient.get('/api/reports/projects/p1').catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as ApiError).status).toBe(404);
    expect((failure as ApiError).message).toBe('Project not found');
  });

  it('keeps the existing fallback message when the body is not JSON', async () => {
    fetchMock.mockResolvedValue(new Response('<html>Not Found</html>', { status: 404 }));

    const failure = await apiClient.get('/api/missing').catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).status).toBe(404);
    expect((failure as ApiError).message).toBe('Request failed');
  });

  it('keeps the status-based fallback message when the body has no error field', async () => {
    fetchMock.mockResolvedValue(jsonResponse(500, {}));

    const failure = await apiClient.get('/api/boom').catch((e: unknown) => e);

    expect((failure as ApiError).status).toBe(500);
    expect((failure as ApiError).message).toBe('Request failed with status 500');
  });
});
