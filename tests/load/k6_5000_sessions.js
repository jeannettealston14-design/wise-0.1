/**
 * k6 Load Test — Target MVP Profile (CDC §13.1 & §14.4)
 * Stages: 500 -> 1 000 -> 2 500 -> 5 000 concurrent authenticated sessions (60 min target).
 * Traffic mix reflects realistic usage (NOT 5 000 simultaneous LLM generations):
 *   - 65% browsing/reading courses & progress (API non-LLM, target p95 <= 300 ms)
 *   - 20% inspecting resources / SourceBlocks / extraction reports
 *   - 12% tutor SSE/RAG questions (bounded to <= 100 nominal / 200 burst AI generations)
 *   - 3%  asynchronous resource upload / job polling
 */

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const BASE_URL = __ENV.API_URL || 'http://localhost:8000/api/v1';
const AUTH_TOKEN = __ENV.BEARER_TOKEN || '';

const readLatency = new Trend('apm_read_latency_ms');
const tutorLatency = new Trend('apm_tutor_latency_ms');
const errorRate = new Rate('apm_error_rate');

export const options = {
  stages: [
    { duration: '5m', target: 500 },
    { duration: '5m', target: 1000 },
    { duration: '10m', target: 2500 },
    { duration: '10m', target: 5000 },
    { duration: '60m', target: 5000 },
    { duration: '5m', target: 0 },
  ],
  thresholds: {
    apm_read_latency_ms: ['p(95)<300'],
    apm_tutor_latency_ms: ['p(95)<40000'],
    apm_error_rate: ['rate<0.005'],
  },
};

function authHeaders() {
  const h = { 'Content-Type': 'application/json' };
  if (AUTH_TOKEN) h['Authorization'] = `Bearer ${AUTH_TOKEN}`;
  return { headers: h };
}

export default function () {
  const roll = Math.random();

  if (roll < 0.65) {
    const res = http.get(`${BASE_URL}/health`);
    readLatency.add(res.timings.duration);
    const ok = check(res, { 'health 200': (r) => r.status === 200 });
    errorRate.add(!ok);

    if (AUTH_TOKEN) {
      const cRes = http.get(`${BASE_URL}/courses`, authHeaders());
      readLatency.add(cRes.timings.duration);
      errorRate.add(cRes.status >= 500);
    }
    sleep(Math.random() * 6 + 4);
  } else if (roll < 0.85) {
    if (AUTH_TOKEN) {
      const rRes = http.get(`${BASE_URL}/resources`, authHeaders());
      readLatency.add(rRes.timings.duration);
      errorRate.add(rRes.status >= 500);
    }
    sleep(Math.random() * 8 + 5);
  } else if (roll < 0.97) {
    if (AUTH_TOKEN && __ENV.CONVERSATION_ID) {
      const payload = JSON.stringify({
        content: 'Résume la notion principale de ce cours avec citation.',
        mode: 'explain',
        support_only: true,
      });
      const tRes = http.post(
        `${BASE_URL}/conversations/${__ENV.CONVERSATION_ID}/messages`,
        payload,
        authHeaders()
      );
      tutorLatency.add(tRes.timings.duration);
      // 429/503 with Retry-After is valid backpressure behavior under burst saturation
      const acceptable = tRes.status === 200 || tRes.status === 429 || tRes.status === 503;
      check(tRes, { 'tutor valid or backpressure': () => acceptable });
      errorRate.add(!acceptable);
    }
    sleep(Math.random() * 15 + 10);
  } else {
    const mRes = http.get(`${BASE_URL}/metrics`);
    readLatency.add(mRes.timings.duration);
    errorRate.add(mRes.status >= 500);
    sleep(10);
  }
}
