// Accounts and sessions. A session token is `<session id>.<secret>`; only a hash of the secret is stored.
import { createHash, type KeyObject, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  type CanActivate,
  Controller,
  createParamDecorator,
  type ExecutionContext,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  HttpException,
  Injectable,
  Post,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { network } from '@uz3d/game/network';
import { signingKey, signTicket, TICKET_SECONDS } from '@uz3d/game/ticket';
import type { FastifyRequest } from 'fastify';
import type { Kysely } from 'kysely';
import { Db, type Tables } from './db.ts';
import { Limit } from './limit.ts';

/** A session lives this long after its last use. */
const SESSION_DAYS = 90;
const DAY = 86_400_000;
const TOKEN = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/;
const CLOSED = ['suspended', 'deletion_requested', 'deleted'];
/** Without 0, O, 1, I and L, so a code can be read aloud. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

const hash = (secret: string) => createHash('sha256').update(secret).digest('hex');

export interface Session {
  id: string;
  account: string;
}
export interface Me {
  code: string;
  name: string;
  state: string;
  age: 'teen' | 'adult';
}

@Injectable()
export class Auth {
  private readonly key?: KeyObject;
  constructor(private readonly db: Db) {
    const key = process.env.TICKET_PRIVATE_KEY;
    if (key) this.key = signingKey(key);
    else console.warn('TICKET_PRIVATE_KEY is not set: login to the game is off');
  }

  /** Account, public profile and player together, or nothing. */
  async createGuest(): Promise<{ token: string; account: Me }> {
    const code = Array.from({ length: 10 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
    const name = `Mehmon ${randomInt(1000, 10_000)}`;
    return this.db.q.transaction().execute(async (q) => {
      const { id } = await q
        .insertInto('iam.account')
        .values({ public_code: code, state: 'guest' })
        .returning('id')
        .executeTakeFirstOrThrow();
      await q.insertInto('iam.profile').values({ account_id: id, display_name: name }).execute();
      await q.insertInto('game.player').values({ account_id: id }).execute();
      const token = await this.open(q, id);
      return { token, account: { code, name, state: 'guest', age: 'teen' as const } };
    });
  }

  /** A new session of an account; every way of logging in ends here. */
  async open(q: Kysely<Tables>, account: string): Promise<string> {
    const secret = randomBytes(32).toString('base64url');
    const { id } = await q
      .insertInto('iam.session')
      .values({
        account_id: account,
        refresh_hash: hash(secret),
        expires_at: new Date(Date.now() + SESSION_DAYS * DAY),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return `${id}.${secret}`;
  }

  /** The live session behind an `Authorization: Bearer` header. */
  async session(header: string | undefined): Promise<Session> {
    const [, id, secret] = TOKEN.exec(header?.replace(/^Bearer /, '') ?? '') ?? [];
    if (!id) throw new UnauthorizedException();
    const s = await this.db.q
      .selectFrom('iam.session as s')
      .innerJoin('iam.account as a', 'a.id', 's.account_id')
      .select(['s.account_id', 's.refresh_hash', 's.expires_at', 'a.state'])
      .where('s.id', '=', id)
      .where('s.revoked_at', 'is', null)
      .where('s.expires_at', '>', new Date())
      .executeTakeFirst();
    if (!s || !timingSafeEqual(Buffer.from(hash(secret)), Buffer.from(s.refresh_hash)))
      throw new UnauthorizedException();
    if (CLOSED.includes(s.state)) throw new ForbiddenException('account is closed');
    // written at most once a day per session
    if (s.expires_at.getTime() < Date.now() + (SESSION_DAYS - 1) * DAY) {
      const expires_at = new Date(Date.now() + SESSION_DAYS * DAY);
      await this.db.q.updateTable('iam.session').set({ expires_at }).where('id', '=', id).execute();
      await this.db.q
        .updateTable('iam.account')
        .set({ last_seen_at: new Date() })
        .where('id', '=', s.account_id)
        .execute();
    }
    return { id, account: s.account_id };
  }

  async logout(s: Session): Promise<void> {
    await this.db.q.updateTable('iam.session').set({ revoked_at: new Date() }).where('id', '=', s.id).execute();
  }

  private profile(account: string) {
    return this.db.q
      .selectFrom('iam.account as a')
      .innerJoin('iam.profile as p', 'p.account_id', 'a.id')
      .innerJoin('game.player as g', 'g.account_id', 'a.id')
      .select(['a.public_code', 'a.state', 'a.age_mode', 'p.display_name', 'g.id as player'])
      .where('a.id', '=', account)
      .executeTakeFirstOrThrow();
  }

  async me(s: Session): Promise<Me> {
    const p = await this.profile(s.account);
    return { code: p.public_code, name: p.display_name, state: p.state, age: p.age_mode as Me['age'] };
  }

  /** A short pass for the game server, good for one entry. */
  async ticket(s: Session): Promise<{ ticket: string; expiresIn: number }> {
    if (!this.key) throw new ServiceUnavailableException('login to the game is off: no ticket key');
    const p = await this.profile(s.account);
    const ticket = signTicket(
      {
        account: s.account,
        player: p.player,
        name: p.display_name.slice(0, 40),
        guest: p.state === 'guest',
        age: p.age_mode as Me['age'],
        id: randomUUID(),
        expires: Math.floor(Date.now() / 1000) + TICKET_SECONDS,
      },
      this.key,
    );
    return { ticket, expiresIn: TICKET_SECONDS };
  }
}

type Authed = FastifyRequest & { session: Session };

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: Auth) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Authed>();
    req.session = await this.auth.session(req.headers.authorization);
    return true;
  }
}
const Current = createParamDecorator(
  (_: unknown, c: ExecutionContext) => c.switchToHttp().getRequest<Authed>().session,
);

const TEN_MINUTES = 600_000;

@Controller()
export class AuthController {
  /** Per network, generous because mobile operators put many phones behind one address. */
  private readonly guests = new Limit(Number(process.env.API_GUEST_LIMIT ?? 30), TEN_MINUTES);
  /** One subscriber can hold a whole IPv6 /48 of 65536 networks, so that is limited too. IPv4 never reaches it. */
  private readonly wide = new Limit(10 * Number(process.env.API_GUEST_LIMIT ?? 30), TEN_MINUTES);
  /** Against a crowd of addresses filling the database. */
  private readonly all = new Limit(Number(process.env.API_GUEST_LIMIT_ALL ?? 3000), TEN_MINUTES);
  constructor(private readonly auth: Auth) {}

  @Post('auth/guest')
  @Header('Cache-Control', 'no-store')
  guest(@Req() req: FastifyRequest) {
    // A browser names the page that sends a POST. Another site must not spend its visitors' allowance.
    const { origin } = req.headers;
    if (origin !== undefined && !process.env.API_CORS_ORIGINS?.split(',').includes(origin))
      throw new ForbiddenException('unknown origin');
    if (!this.guests.take(network(req.ip)) || !this.wide.take(network(req.ip, 48)) || !this.all.take(''))
      throw new HttpException('too many new guests', 429);
    return this.auth.createGuest();
  }

  @Post('auth/logout')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  logout(@Current() session: Session) {
    return this.auth.logout(session);
  }

  @Get('me')
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  me(@Current() session: Session) {
    return this.auth.me(session);
  }

  @Post('game/ticket')
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  ticket(@Current() session: Session) {
    return this.auth.ticket(session);
  }
}
