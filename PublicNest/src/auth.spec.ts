import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ApiTokenGuard, requireNodeToken, requireToken } from './auth';

const TOKEN = 'test-token-0123456789';
const context = (authorization?: string) =>
  ({ switchToHttp: () => ({ getRequest: () => ({ headers: { authorization } }) }) }) as unknown as ExecutionContext;

describe('auth', () => {
  beforeEach(() => {
    process.env.EDGECTRL_API_TOKEN = TOKEN;
  });
  afterEach(() => {
    delete process.env.EDGECTRL_API_TOKEN;
  });

  it('refuses missing or short tokens', () => {
    process.env.EDGECTRL_API_TOKEN = 'short';
    expect(() => requireToken('EDGECTRL_API_TOKEN')).toThrow('EDGECTRL_API_TOKEN');
    delete process.env.EDGECTRL_API_TOKEN;
    expect(() => new ApiTokenGuard()).toThrow('EDGECTRL_API_TOKEN');
  });

  it('accepts only the configured API token', () => {
    const guard = new ApiTokenGuard();
    expect(guard.canActivate(context(`Bearer ${TOKEN}`))).toBe(true);
    for (const header of [undefined, '', TOKEN, 'Bearer wrong', `Basic ${TOKEN}`]) {
      expect(() => guard.canActivate(context(header))).toThrow(UnauthorizedException);
    }
  });

  it('rejects sockets without the node token', () => {
    const run = (auth: unknown) => {
      const next = jest.fn();
      requireNodeToken(TOKEN)({ handshake: { auth } } as any, next);
      return next.mock.calls[0][0];
    };
    expect(run({ token: TOKEN })).toBeUndefined();
    expect(run({ token: 'wrong' })).toBeInstanceOf(Error);
    expect(run({})).toBeInstanceOf(Error);
    expect(run(undefined)).toBeInstanceOf(Error);
  });
});
