import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const bidLatency = new Trend('bid_latency_ms');

export const options = {
  vus: Number(__ENV.VUS || 25),
  duration: __ENV.DURATION || '20s',
  thresholds: {
    bid_latency_ms: ['p(95)<500'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:5000/api';
const AUCTION_ID = __ENV.AUCTION_ID || '';
const TOKENS = (__ENV.TOKENS || '').split(',').filter(Boolean);

export default function () {
  if (!AUCTION_ID || TOKENS.length === 0) {
    throw new Error('Provide AUCTION_ID and comma-separated TOKENS env vars');
  }

  const token = TOKENS[__VU % TOKENS.length];
  const amount = 100 + __VU * 10 + __ITER * 5;
  const idempotencyKey = `k6-${__VU}-${__ITER}-${Date.now()}`;

  const res = http.post(
    `${BASE_URL}/auctions/${AUCTION_ID}/bids`,
    JSON.stringify({ amount, idempotencyKey }),
    {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    }
  );

  bidLatency.add(res.timings.duration);

  check(res, {
    'accepted or cleanly rejected (no 5xx)': (r) => r.status < 500,
  });

  sleep(0.3);
}
