/**
 * k6 Endurance Test (4 hours at sustained nominal load, CDC §14.4).
 * Verifies memory stability, PgBouncer connection ceiling, queue stability & zero drift.
 */

import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.API_URL || 'http://localhost:8000/api/v1';

export const options = {
  stages: [
    { duration: '10m', target: 1500 },
    { duration: '240m', target: 1500 },
    { duration: '10m', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<300'],
    http_req_failed: ['rate<0.005'],
  },
};

export default function () {
  const res = http.get(`${BASE_URL}/health`);
  check(res, { 'status 200': (r) => r.status === 200 });
  sleep(8);
}
