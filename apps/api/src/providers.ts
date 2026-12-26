// Who vouches for a person. Google and Telegram both hand the browser a signed ID token (OpenID Connect), so one
// check serves both. Only public values are configured: no provider secret is needed to check a signature.
import { createHash } from 'node:crypto';
import { NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createRemoteJWKSet, errors, type JWTPayload, type JWTVerifyGetKey, jwtVerify } from 'jose';

export const PROVIDERS = ['google', 'telegram'] as const;
export type Provider = (typeof PROVIDERS)[number];
export interface Issuer {
  issuer: string[];
  /** Our client id: a token made for somebody else's site is not accepted. */
  audience: string;
  keys: JWTVerifyGetKey;
}
export type Issuers = Partial<Record<Provider, Issuer>>;

export const issuer = (names: string[], audience: string, keys: string): Issuer => ({
  issuer: names,
  audience,
  keys: createRemoteJWKSet(new URL(keys)),
});

export function configuredIssuers(env = process.env): Issuers {
  const all: Issuers = {};
  if (env.GOOGLE_CLIENT_ID)
    all.google = issuer(
      ['https://accounts.google.com', 'accounts.google.com'],
      env.GOOGLE_CLIENT_ID,
      'https://www.googleapis.com/oauth2/v3/certs',
    );
  if (env.TELEGRAM_CLIENT_ID)
    all.telegram = issuer(
      ['https://oauth.telegram.org'],
      env.TELEGRAM_CLIENT_ID,
      'https://oauth.telegram.org/.well-known/jwks.json',
    );
  return all;
}

/** Seconds a sign-in may take from the provider to here. */
const FRESH = 300;

export class IdTokens {
  /** Signed part of each accepted token, until it is too old anyway. */
  private readonly used = new Map<string, number>();
  /** `used` is empty after a restart, so nothing issued before the start is accepted. */
  private readonly started: number;
  private sweep = 0;
  constructor(
    private readonly issuers: Issuers,
    private readonly clock = () => Date.now() / 1000,
  ) {
    this.started = Math.floor(clock());
  }

  /**
   * The provider's permanent number of the person. Each token is accepted once, and only together with the
   * `verifier` whose hash the client put into it as `nonce`.
   */
  async subject(provider: string, token: string, verifier: string): Promise<{ provider: Provider; subject: string }> {
    const name = PROVIDERS.find((p) => p === provider);
    if (!name) throw new NotFoundException();
    const from = this.issuers[name];
    if (!from) throw new ServiceUnavailableException(`login with ${name} is off: no client id`);
    const now = this.clock();
    let claims: JWTPayload;
    try {
      ({ payload: claims } = await jwtVerify(token, from.keys, {
        issuer: from.issuer,
        audience: from.audience,
        algorithms: ['RS256'],
        maxTokenAge: FRESH,
        clockTolerance: 10,
        requiredClaims: ['sub', 'exp'],
        currentDate: new Date(now * 1000),
      }));
    } catch (e) {
      // the provider's keys could not be fetched: that is not the caller's fault
      if (!(e instanceof errors.JOSEError) || e instanceof errors.JWKSTimeout || e.code === 'ERR_JOSE_GENERIC') {
        console.warn(`${name}: keys not fetched`, e);
        throw new ServiceUnavailableException(`${name} cannot be reached`);
      }
      throw new UnauthorizedException('the sign-in is not valid');
    }
    const { sub, iat } = claims;
    // the signature itself can be written in more than one way, what it signs cannot
    const signed = token.slice(0, token.lastIndexOf('.'));
    if (
      typeof sub !== 'string' ||
      !sub ||
      sub.length > 255 ||
      claims.nonce !== createHash('sha256').update(verifier).digest('base64url') ||
      iat! < this.started ||
      this.used.has(signed)
    )
      throw new UnauthorizedException('the sign-in is not valid');
    if (now >= this.sweep) {
      this.sweep = now + 60;
      for (const [key, until] of this.used) if (until <= now) this.used.delete(key);
    }
    // kept well past the last moment the check above could still let it through
    this.used.set(signed, iat! + FRESH + 60);
    return { provider: name, subject: sub };
  }
}
