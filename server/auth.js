import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { rateLimit } from './rate-limit.js';

const userJson = row => ({ id: Number(row.id), email: row.email, name: row.name, role: row.role });
const validEmail = email => typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const validPassword = password => typeof password === 'string' && password.length >= 8 && Buffer.byteLength(password, 'utf8') <= 72;
const validSecret = secret => typeof secret === 'string' && secret.length >= 32 && !/^replace[-_ ]/i.test(secret);

export function createAuthRouter({ pool, secret }) {
  const router = express.Router();
  const sendSession = (res, row) => {
    const user = userJson(row);
    const token = jwt.sign({ sub: String(user.id), role: user.role }, secret, { expiresIn: '7d', algorithm: 'HS256' });
    return res.json({ token, user });
  };
  router.use((_req, res, next) => {
    if (!validSecret(secret)) return res.status(503).json({ error: 'Authentication is not configured' });
    next();
  });
  router.use(rateLimit({ limit: 20, globalLimit: 100, windowMs: 5 * 60 * 1000 }));
  router.post('/signup', async (req, res, next) => {
    try {
      const { email, password, name } = req.body || {};
      if (!validEmail(email) || !validPassword(password) || typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
        return res.status(400).json({ error: 'Enter a valid email, name and password of 8–72 bytes' });
      }
      const hash = await bcrypt.hash(password, 12);
      const { rows } = await pool.query(
        'INSERT INTO users (email,password_hash,name) VALUES ($1,$2,$3) RETURNING id,email,name,role',
        [email.trim().toLowerCase(), hash, name.trim()],
      );
      return sendSession(res, rows[0]);
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'An account with that email already exists' });
      next(error);
    }
  });
  router.post('/login', async (req, res, next) => {
    try {
      const { email, password } = req.body || {};
      if (!validEmail(email) || typeof password !== 'string' || Buffer.byteLength(password, 'utf8') > 72) {
        return res.status(400).json({ error: 'Enter a valid email and password' });
      }
      const { rows } = await pool.query('SELECT id,email,name,role,password_hash FROM users WHERE email=$1', [email.trim().toLowerCase()]);
      if (!rows[0] || !(await bcrypt.compare(password, rows[0].password_hash))) return res.status(401).json({ error: 'Invalid email or password' });
      return sendSession(res, rows[0]);
    } catch (error) { next(error); }
  });
  return router;
}

// Roles come from the database, not from an untrusted token or request body.
export function requireRole({ pool, secret, roles }) {
  return async (req, res, next) => {
    try {
      if (!validSecret(secret)) return res.status(503).json({ error: 'Authentication is not configured' });
      const match = /^Bearer (\S+)$/.exec(req.get('authorization') || '');
      if (!match) return res.status(401).json({ error: 'Authentication required' });
      let claims;
      try { claims = jwt.verify(match[1], secret, { algorithms: ['HS256'] }); }
      catch { return res.status(401).json({ error: 'Invalid or expired token' }); }
      if (!/^\d+$/.test(claims.sub || '')) return res.status(401).json({ error: 'Invalid token' });
      const { rows } = await pool.query('SELECT id,email,name,role FROM users WHERE id=$1', [claims.sub]);
      if (!rows[0]) return res.status(401).json({ error: 'Account not found' });
      if (roles && !roles.includes(rows[0].role)) return res.status(403).json({ error: 'Forbidden' });
      req.user = userJson(rows[0]);
      next();
    } catch (error) { next(error); }
  };
}
