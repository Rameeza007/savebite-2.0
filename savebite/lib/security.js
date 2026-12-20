// Password hashing (bcrypt algorithm, via bcryptjs) and login tokens (JWT).
const BCRYPT_COST = 10;

function makeSecurity({ jwtSecret }) {
  const bcrypt = require('bcryptjs');
  const jwt = require('jsonwebtoken');

  return {
    hashPassword: (password) => bcrypt.hash(password, BCRYPT_COST),
    verifyPassword: (password, hash) => bcrypt.compare(password, hash),
    signToken: (user) => jwt.sign({ sub: String(user.id), role: user.role }, jwtSecret, { expiresIn: '7d' }),
    verifyToken: (token) => {
      try {
        const p = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
        return { id: Number(p.sub), role: p.role };
      } catch (err) {
        return null;
      }
    },
  };
}

module.exports = { makeSecurity };
