import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

describe('Rate limiting (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const auth = (key: string) => ({ Authorization: `Bearer ${key}` });

  it('rejects a missing or unknown API key with 401', async () => {
    await request(app.getHttpServer()).post('/v1/messages').expect(401);
    await request(app.getHttpServer())
      .post('/v1/messages')
      .set(auth('sk_not_a_real_key'))
      .expect(401);
  });

  it('allows up to the tier limit, then returns 429 with headers and a structured body', async () => {
    const server = app.getHttpServer();
    const key = 'sk_test_free'; // 5 per minute

    for (let i = 0; i < 5; i++) {
      const res = await request(server).post('/v1/messages').set(auth(key));
      expect(res.status).toBe(201); // POST default success in Nest
      expect(res.headers['x-ratelimit-limit']).toBe('5');
      expect(res.headers['x-ratelimit-remaining']).toBe(String(4 - i));
    }

    const denied = await request(server).post('/v1/messages').set(auth(key));
    expect(denied.status).toBe(429);
    expect(denied.headers['retry-after']).toBeDefined();
    expect(denied.headers['x-ratelimit-remaining']).toBe('0');
    expect(denied.body).toEqual({
      error: {
        type: 'rate_limit_exceeded',
        message: expect.stringContaining('Rate limit exceeded'),
      },
    });
  });

  it('isolates limits per API key', async () => {
    const server = app.getHttpServer();
    // Exhaust the free key.
    for (let i = 0; i < 5; i++) {
      await request(server).post('/v1/messages').set(auth('sk_test_free'));
    }
    await request(server)
      .post('/v1/messages')
      .set(auth('sk_test_free'))
      .expect(429);

    // A different key on a higher tier is unaffected.
    await request(server)
      .post('/v1/messages')
      .set(auth('sk_test_pro'))
      .expect(201);
  });

  it('exposes observability counters at GET /metrics', async () => {
    const server = app.getHttpServer();
    for (let i = 0; i < 6; i++) {
      await request(server).post('/v1/messages').set(auth('sk_test_free'));
    }

    const res = await request(server).get('/metrics').expect(200);
    expect(res.body.allowed).toBeGreaterThanOrEqual(5);
    expect(res.body.denied).toBeGreaterThanOrEqual(1);
    expect(res.body.denyRate).toBeGreaterThan(0);
    expect(res.body.topThrottledKeys[0].key).toBe('sk_test_free');
  });
});
