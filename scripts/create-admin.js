import 'dotenv/config';
import bcrypt from 'bcryptjs';
import pg from 'pg';

const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password, ADMIN_NAME: name } = process.env;
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name?.trim() || typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
  console.error('Set ADMIN_EMAIL, ADMIN_NAME and an ADMIN_PASSWORD of at least 12 characters (maximum 72 UTF-8 bytes).');
  process.exit(1);
}
const pool = new pg.Pool(process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL } : {});
try {
  const hash = await bcrypt.hash(password, 12);
  await pool.query('INSERT INTO users(email,password_hash,name,role) VALUES ($1,$2,$3,$4)', [email.trim().toLowerCase(), hash, name.trim(), 'admin']);
  console.log('Admin account created. Remove the temporary ADMIN_PASSWORD environment variable.');
} catch (error) {
  console.error(error.code === '23505' ? 'An account with that email already exists; no account was changed.' : 'Admin account creation failed.');
  process.exitCode = 1;
} finally { await pool.end(); }
