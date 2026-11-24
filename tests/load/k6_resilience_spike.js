/**
 * k6 Spike & Resilience Test (300 req/s for 5 min + backpressure verification, CDC §13.1 & §14.4).
 */

import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.API_URL || 'http://localhost:8000/api/v1';

export const options = {
  scenarios: {
    api_spike_300rps: {
      executor: 'constant-arrival-rate',
      rate: 300,
      timeUnit: '1s',
      duration: '5m',
      preAllocatedVUs: 100,
      maxVUs: 400,
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<300'],
  },
};

export default function () {
  const res = http.get(`${BASE_URL}/health`);
  check(res, {
    '200 or 429 backpressure': (r) => r.status === 200 || r.status === 429,
  });
}
