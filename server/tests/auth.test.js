const request = require('supertest');
const app = require('../src/app');

describe('Health & Auth API', () => {
  describe('GET /api/health', () => {
    it('returns 200 with ok status', async () => {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.timestamp).toBeDefined();
    });
  });

  describe('POST /api/auth/register', () => {
    it('registers a new user and returns user + accessToken + refresh cookie', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'Alice Buyer',
        email: 'Alice@Example.com',
        password: 'password123',
      });

      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({
        name: 'Alice Buyer',
        email: 'alice@example.com',
        role: 'user',
      });
      expect(res.body.user.passwordHash).toBeUndefined();
      expect(res.body.accessToken).toBeDefined();
      expect(res.headers['set-cookie']).toBeDefined();
      expect(res.headers['set-cookie'][0]).toMatch(/refreshToken=/);
      expect(res.headers['set-cookie'][0]).toMatch(/HttpOnly/);
    });

    it('rejects duplicate email with 409', async () => {
      await request(app).post('/api/auth/register').send({
        name: 'Alice',
        email: 'alice@example.com',
        password: 'password123',
      });

      const res = await request(app).post('/api/auth/register').send({
        name: 'Alice Two',
        email: 'ALICE@example.com',
        password: 'password123',
      });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('EMAIL_TAKEN');
    });

    it('validates input with Zod and returns 400 on invalid payload', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'A',
        email: 'not-an-email',
        password: 'short',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(res.body.error.details)).toBe(true);
    });
  });

  describe('POST /api/auth/login', () => {
    beforeEach(async () => {
      await request(app).post('/api/auth/register').send({
        name: 'Bob Seller',
        email: 'bob@example.com',
        password: 'securePassword1',
      });
    });

    it('logs in with valid credentials', async () => {
      const res = await request(app).post('/api/auth/login').send({
        email: 'bob@example.com',
        password: 'securePassword1',
      });

      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe('bob@example.com');
      expect(res.body.user.passwordHash).toBeUndefined();
      expect(res.body.accessToken).toBeDefined();
      expect(res.headers['set-cookie']).toBeDefined();
    });

    it('rejects wrong password with 401', async () => {
      const res = await request(app).post('/api/auth/login').send({
        email: 'bob@example.com',
        password: 'wrongPassword',
      });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    });

    it('rejects unknown email with 401', async () => {
      const res = await request(app).post('/api/auth/login').send({
        email: 'nobody@example.com',
        password: 'securePassword1',
      });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    });
  });

  describe('GET /api/auth/me', () => {
    it('returns the authenticated user', async () => {
      const reg = await request(app).post('/api/auth/register').send({
        name: 'Carol',
        email: 'carol@example.com',
        password: 'password123',
      });

      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${reg.body.accessToken}`);

      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe('carol@example.com');
      expect(res.body.user.passwordHash).toBeUndefined();
    });

    it('returns 401 without token', async () => {
      const res = await request(app).get('/api/auth/me');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns 401 with invalid token', async () => {
      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer invalid.jwt.token');

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_TOKEN');
    });
  });

  describe('POST /api/auth/refresh & /api/auth/logout', () => {
    it('refreshes accessToken using httpOnly cookie and clears it on logout', async () => {
      const agent = request.agent(app);

      await agent.post('/api/auth/register').send({
        name: 'Dave',
        email: 'dave@example.com',
        password: 'password123',
      });

      const refreshRes = await agent.post('/api/auth/refresh');
      expect(refreshRes.status).toBe(200);
      expect(refreshRes.body.accessToken).toBeDefined();

      const logoutRes = await agent.post('/api/auth/logout');
      expect(logoutRes.status).toBe(200);
      expect(logoutRes.body.ok).toBe(true);

      const postLogoutRefresh = await agent.post('/api/auth/refresh');
      expect(postLogoutRefresh.status).toBe(401);
    });
  });
});
