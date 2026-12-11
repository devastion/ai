export const findByEmail = (db, email) =>
  db.query('SELECT id, email, created_at FROM users WHERE email = $1', [email]);

export const createUser = (db, email) =>
  db.query('INSERT INTO users (email) VALUES ($1) RETURNING id', [email]);

export const changeEmail = (db, id, email) =>
  db.query('UPDATE users SET email = $1 WHERE id = $2', [email, id]);
