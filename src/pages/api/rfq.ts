import type { APIRoute } from 'astro';
import { processRfqEdgeRelay } from '../../scripts/rfqEdgeRelayCore.js';

export const prerender = false;

const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

export const POST: APIRoute = async ({ request, locals }) => {
  let body: Record<string, any> | null = null;
  try {
    const rawText = await request.text();
    body = rawText ? JSON.parse(rawText) : null;
  } catch {
    return new Response(
      JSON.stringify({ ok: false, status: 'invalid_json', error: 'invalid_json' }),
      { status: 400, headers: JSON_HEADERS }
    );
  }

  const runtimeEnv = (locals as any)?.runtime?.env || {};
  const result = await processRfqEdgeRelay({
    method: request.method,
    body,
    env: runtimeEnv,
    requestUrl: request.url,
  });

  return new Response(JSON.stringify(result.payload), {
    status: result.status,
    headers: JSON_HEADERS,
  });
};

export const ALL: APIRoute = async ({ request }) => {
  return new Response(
    JSON.stringify({ ok: false, status: 'method_not_allowed', error: `Method ${request.method} not allowed` }),
    {
      status: 405,
      headers: {
        ...JSON_HEADERS,
        Allow: 'POST',
      },
    }
  );
};
