import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'crypto';
import { Socket } from 'socket.io';

const MIN_TOKEN_LENGTH = 16;

/** 환경변수에서 토큰을 읽는다. 없거나 너무 짧으면 오류 */
export function requireToken(name: string): string {
  const token = process.env[name];
  if (!token || token.length < MIN_TOKEN_LENGTH) {
    throw new Error(
      `${name} is required (at least ${MIN_TOKEN_LENGTH} characters). Example: openssl rand -hex 32`,
    );
  }
  return token;
}

function tokenMatches(actual: unknown, expected: string): boolean {
  const hash = (value: string) => createHash('sha256').update(value).digest();
  return typeof actual === 'string' && timingSafeEqual(hash(actual), hash(expected));
}

/** HTTP API: Authorization: Bearer <EDGECTRL_API_TOKEN> */
@Injectable()
export class ApiTokenGuard implements CanActivate {
  private readonly token = requireToken('EDGECTRL_API_TOKEN');

  canActivate(context: ExecutionContext): boolean {
    const header: string = context.switchToHttp().getRequest().headers.authorization || '';
    const match = /^Bearer (\S+)$/i.exec(header);
    if (!match || !tokenMatches(match[1], this.token)) {
      throw new UnauthorizedException({ error: 'Unauthorized', status: 'error' });
    }
    return true;
  }
}

/** Socket.IO 미들웨어: 연결 시 auth.token 확인 (등록 이전에 거부) */
export function requireNodeToken(expected: string) {
  return (socket: Socket, next: (err?: Error) => void) => {
    next(tokenMatches(socket.handshake.auth?.token, expected) ? undefined : new Error('Unauthorized'));
  };
}
