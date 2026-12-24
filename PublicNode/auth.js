// 공유 토큰 인증 (HTTP API, EdgeNode 등록)
const { createHash, timingSafeEqual } = require('crypto');

const MIN_TOKEN_LENGTH = 16;

/**
 * 환경변수에서 토큰을 읽는다. 없거나 너무 짧으면 기동하지 않는다.
 */
function requireToken(name) {
  const token = process.env[name];
  if (!token || token.length < MIN_TOKEN_LENGTH) {
    console.error(`${name} is required (at least ${MIN_TOKEN_LENGTH} characters). Example: openssl rand -hex 32`);
    process.exit(1);
  }
  return token;
}

function tokenMatches(actual, expected) {
  const hash = (value) => createHash('sha256').update(value).digest();
  return typeof actual === 'string' && timingSafeEqual(hash(actual), hash(expected));
}

/**
 * Express 미들웨어: Authorization: Bearer <token>
 */
function requireApiToken(expected) {
  return (req, res, next) => {
    const match = /^Bearer (\S+)$/i.exec(req.headers.authorization || '');
    if (!match || !tokenMatches(match[1], expected)) {
      return res.status(401).json({ error: 'Unauthorized', status: 'error' });
    }
    next();
  };
}

/**
 * Socket.IO 미들웨어: 연결 시 auth.token 확인 (등록 이전에 거부)
 */
function requireNodeToken(expected) {
  return (socket, next) => {
    if (!tokenMatches(socket.handshake.auth?.token, expected)) {
      console.warn(`Rejected unauthorized client: ${socket.id}`);
      return next(new Error('Unauthorized'));
    }
    next();
  };
}

module.exports = { requireToken, requireApiToken, requireNodeToken };
