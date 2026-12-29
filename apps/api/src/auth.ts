// Accounts, ways of signing in and sessions. A session token is `<session id>.<secret>`; only a hash of the secret is stored.
import { createHash, type KeyObject, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  Body,
  type CanActivate,
  ConflictException,
  Controller,
  createParamDecorator,
  type ExecutionContext,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  HttpException,
  Injectable,
  Param,
  Post,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { network } from '@uz3d/game/network';
import { nearMark, signingKey, signTicket, TICKET_SECONDS } from '@uz3d/game/ticket';
import type { FastifyRequest } from 'fastify';
import { type Kysely, sql } from 'kysely';
import { z } from 'zod';
import { Db, type Tables } from './db.ts';
import { type GuestCodes, guestCodes } from './guest-code.ts';
import { Limit } from './limit.ts';
import { IdTokens, type Provider } from './providers.ts';

/** A session lives this long after its last use. */
const SESSION_DAYS = 90;
const DAY = 86_400_000;
/** The game is for twelve and up (12+ and 18+ modes). */
const YOUNGEST = 12;
/** The day birthdays are counted on, wherever the database runs. */
export const today = sql`(now() at time zone 'Asia/Tashkent')::date`;
/** How fresh a session must be to add a sign-in to an account that already has one. */
const RECENT = 600_000;
const TOKEN = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/;
const CLOSED = ['suspended', 'deletion_requested', 'deleted'];
/** Without 0, O, 1, I and L, so a code can be read aloud. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** A stolen token of an old session must not get at what only the owner should. A guest cannot sign in again. */
export async function fresh(q: Kysely<Tables>, s: Session): Promise<void> {
  const r = await q
    .selectFrom('iam.session as x')
    .innerJoin('iam.account as a', 'a.id', 'x.account_id')
    .select(['a.state', 'x.created_at'])
    .where('x.id', '=', s.id)
    // ended since the request was let in, by logging out everywhere for one
    .where('x.revoked_at', 'is', null)
    .executeTakeFirst();
  if (!r) throw new UnauthorizedException();
  if (r.state !== 'guest' && r.created_at.getTime() < Date.now() - RECENT)
    throw new ForbiddenException('sign in again first');
}

/** A ban that holds now: the account keeps its session, to read why and appeal, but gets no ticket. */
export const activeSanction = (q: Kysely<Tables>, account: string) =>
  q
    .selectFrom('social.sanction')
    .select('id')
    .where('account_id', '=', account)
    .where('kind', 'in', ['suspension', 'permanent_ban'])
    .where('revoked_at', 'is', null)
    .where(sql<boolean>`active @> now()`)
    .limit(1)
    .executeTakeFirst();

/**
 * A real, open account with the permission; anything else about it (region, a second factor) refuses. Some rights ask
 * for a recent sign-in as well, so that a token taken from a browser does not carry them for long.
 */
export async function may(q: Kysely<Tables>, s: Session, permission: string): Promise<void> {
  const found = await q
    .selectFrom('iam.account_role as r')
    .innerJoin('iam.account as a', 'a.id', 'r.account_id')
    .innerJoin('iam.role_permission as rp', 'rp.role_id', 'r.role_id')
    .innerJoin('iam.permission as p', 'p.id', 'rp.permission_id')
    .select(
      sql<boolean>`(p.signed_in_within is null or exists
        (select 1 from iam.session x where x.id = ${s.id} and x.created_at > now() - p.signed_in_within))`.as('fresh'),
    )
    .where('r.account_id', '=', s.account)
    .where('a.state', '=', 'active')
    .where('r.admin_unit_id', 'is', null)
    .where('p.code', '=', permission)
    .where(
      sql<boolean>`(p.mfa_within is null or exists
        (select 1 from iam.session x where x.id = ${s.id} and x.mfa_at > now() - p.mfa_within))`,
    )
    .executeTakeFirst();
  if (!found || (await activeSanction(q, s.account))) throw new ForbiddenException();
  // said only to somebody who has the right
  if (!found.fresh) throw new ForbiddenException('sign in again first');
}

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
  /** Whether the date of birth was given; the client asks while it was not. */
  declared: boolean;
}

@Injectable()
export class Auth {
  private readonly key?: KeyObject;
  /** There when login to the game is on. */
  readonly codes?: GuestCodes;
  constructor(private readonly db: Db) {
    const key = process.env.TICKET_PRIVATE_KEY;
    if (key) {
      this.key = signingKey(key);
      this.codes = guestCodes(this.key);
    } else console.warn('TICKET_PRIVATE_KEY is not set: login to the game is off');
  }

  /** Account, public profile and player together; call it inside a transaction. */
  private async create(q: Kysely<Tables>, state: 'guest' | 'active'): Promise<string> {
    const code = Array.from({ length: 10 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
    // never the provider's name of the person: the player chooses what others see
    const name = `${state === 'guest' ? 'Mehmon' : 'Öyinçi'} ${randomInt(1000, 10_000)}`;
    const { id } = await q
      .insertInto('iam.account')
      .values({ public_code: code, state })
      .returning('id')
      .executeTakeFirstOrThrow();
    await q.insertInto('iam.profile').values({ account_id: id, display_name: name }).execute();
    await q.insertInto('game.player').values({ account_id: id }).execute();
    return id;
  }

  private async signedIn(q: Kysely<Tables>, account: string): Promise<{ token: string; account: Me }> {
    const token = await this.open(q, account);
    return { token, account: this.describe(await this.profile(account, q)) };
  }

  createGuest(): Promise<{ token: string; account: Me }> {
    return this.db.q.transaction().execute(async (q) => this.signedIn(q, await this.create(q, 'guest')));
  }

  /**
   * Signs in, or up, with what a provider vouched for. With a session the sign-in is added to that account, so a
   * guest keeps everything; the old token is then replaced.
   */
  async login(
    provider: Provider,
    subject: string,
    session?: Session,
  ): Promise<{ token: string; account: Me; restored?: boolean }> {
    const once = () =>
      this.db.q.transaction().execute(async (q) => {
        const { account, restored } = session
          ? { account: await this.add(q, provider, subject, session), restored: false }
          : await this.enter(q, provider, subject);
        await q
          .updateTable('iam.identity')
          .set({ last_used_at: new Date() })
          .where('provider', '=', provider)
          .where('subject', '=', subject)
          .execute();
        const signed = await this.signedIn(q, account);
        // said aloud: signing in has called off the removal the player asked for
        return restored ? { ...signed, restored } : signed;
      });
    // two first sign-ins at the same moment: one of them finds the other's account on the second try
    return once().catch((e) => {
      if ((e as { code?: string }).code === '23505') return once();
      throw e;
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

  private owner(q: Kysely<Tables>, provider: Provider, subject: string) {
    return q
      .selectFrom('iam.identity as i')
      .innerJoin('iam.account as a', 'a.id', 'i.account_id')
      .select(['i.account_id', 'a.state'])
      .where('i.provider', '=', provider)
      .where('i.subject', '=', subject)
      .executeTakeFirst();
  }

  /** The account this sign-in belongs to, made now if there is none. */
  private async enter(q: Kysely<Tables>, provider: Provider, subject: string) {
    const known = await this.owner(q, provider, subject);
    if (known) {
      // locked, so that erasing the account and coming back to it cannot both happen
      const { state } = await q
        .selectFrom('iam.account')
        .select('state')
        .where('id', '=', known.account_id)
        .forNoKeyUpdate()
        .executeTakeFirstOrThrow();
      // read again: it may have been taken off the account while this waited, and is then a new sign-in
      if (await this.owner(q, provider, subject)) return this.comeBack(q, known.account_id, state);
    }
    const account = await this.create(q, 'active');
    await q
      .insertInto('iam.identity')
      .values({ account_id: account, provider, subject, verified_at: new Date(), is_primary: true })
      .execute();
    return { account, restored: false };
  }

  /** Signing in to an account whose removal was asked for calls the removal off. */
  private async comeBack(q: Kysely<Tables>, account: string, state: string) {
    const restored = state === 'deletion_requested';
    if (restored) {
      await q.updateTable('iam.account').set({ state: 'active' }).where('id', '=', account).execute();
      await q
        .updateTable('iam.data_request')
        .set({ state: 'rejected' })
        .where('account_id', '=', account)
        .where('kind', '=', 'delete')
        .where('state', '=', 'received')
        .execute();
    } else if (CLOSED.includes(state)) throw new ForbiddenException('account is closed');
    return { account, restored };
  }

  /** Adds the sign-in to the account of the session and ends that session. */
  private async add(q: Kysely<Tables>, provider: Provider, subject: string, session: Session): Promise<string> {
    // locked first: whatever else adds to this account waits here and then sees what this did
    const { state } = await q
      .selectFrom('iam.account')
      .select('state')
      .where('id', '=', session.account)
      .forUpdate()
      .executeTakeFirstOrThrow();
    if (CLOSED.includes(state)) throw new ForbiddenException('account is closed');
    // a token is replaced once: a logout or another addition since it was checked wins
    const old = await q
      .updateTable('iam.session')
      .set({ revoked_at: new Date() })
      .where('id', '=', session.id)
      .where('revoked_at', 'is', null)
      .returning('created_at')
      .executeTakeFirst();
    if (!old) throw new UnauthorizedException();
    const known = await this.owner(q, provider, subject);
    if (known) {
      if (known.account_id !== session.account) throw new ConflictException('this sign-in belongs to another account');
      return session.account;
    }
    // a stolen token of an old session must not buy its thief a way in of their own
    if (state !== 'guest' && old.created_at.getTime() < Date.now() - RECENT)
      throw new ForbiddenException('sign in again first');
    // nor, for an account with rights over others, at any age: whoever held its token for a minute would keep it
    if (
      await q.selectFrom('iam.account_role').select('id').where('account_id', '=', session.account).executeTakeFirst()
    )
      throw new ForbiddenException('an account with a role takes no new sign-in');
    const other = await q
      .selectFrom('iam.identity')
      .select('id')
      .where('account_id', '=', session.account)
      .where('provider', '=', provider)
      .executeTakeFirst();
    if (other) throw new ConflictException(`the account already has another ${provider} sign-in`);
    await q
      .insertInto('iam.identity')
      .values({ account_id: session.account, provider, subject, verified_at: new Date() })
      .execute();
    await q
      .updateTable('iam.account')
      .set({ state: 'active' })
      .where('id', '=', session.account)
      .where('state', '=', 'guest')
      .execute();
    return session.account;
  }

  async logout(s: Session): Promise<void> {
    await this.db.q.updateTable('iam.session').set({ revoked_at: new Date() }).where('id', '=', s.id).execute();
  }

  private profile(account: string, q: Kysely<Tables> = this.db.q) {
    return q
      .selectFrom('iam.account as a')
      .innerJoin('iam.profile as p', 'p.account_id', 'a.id')
      .innerJoin('game.player as g', 'g.account_id', 'a.id')
      .select([
        'a.public_code',
        'a.state',
        'a.age_mode',
        'p.display_name',
        'g.id as player',
        sql<number | null>`extract(year from age(${today}, a.birth_date))::int`.as('years'),
      ])
      .where('a.id', '=', account)
      .executeTakeFirstOrThrow();
  }

  private describe(p: {
    public_code: string;
    display_name: string;
    state: string;
    age_mode: string;
    years: number | null;
  }): Me {
    // a teenager grows up without saying anything again
    const age = p.years !== null && p.years >= 18 ? 'adult' : (p.age_mode as Me['age']);
    return { code: p.public_code, name: p.display_name, state: p.state, age, declared: p.years !== null };
  }

  /** Asked once: an answer that could be changed would be changed by exactly those it keeps out. */
  async declareAge(s: Session, birthDate: string): Promise<Me> {
    if (birthDate < '1900-01-01' || birthDate > new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10))
      // Tashkent is UTC+5
      throw new BadRequestException('not a date of birth');
    await this.db.q.transaction().execute(async (q) => {
      const done = await q
        .updateTable('iam.account')
        .set({
          birth_date: birthDate,
          age_mode: sql<string>`case when ${birthDate}::date <= ${today} - interval '18 years' then 'adult' else 'teen' end`,
        })
        .where('id', '=', s.account)
        .where('birth_date', 'is', null)
        .returning('age_mode')
        .executeTakeFirst();
      if (!done) throw new ConflictException('the date of birth is already given');
      await q
        .insertInto('iam.age_verification')
        .values({
          account_id: s.account,
          method: 'self_declared',
          is_adult: done.age_mode === 'adult',
          checked_at: new Date(),
        })
        .execute();
    });
    return this.me(s);
  }

  async me(s: Session): Promise<Me> {
    return this.describe(await this.profile(s.account));
  }

  /** A code for a link that puts one friend beside its maker: once, within the hour, between adults. */
  async invite(s: Session): Promise<{ code: string; expiresIn: number }> {
    const p = await this.profile(s.account);
    if (this.describe(p).age !== 'adult') throw new ForbiddenException('adults only');
    if (await activeSanction(this.db.q, s.account)) throw new ForbiddenException('suspended');
    const code = randomBytes(16).toString('base64url');
    await this.db.q
      .insertInto('social.invite')
      .values({ account_id: s.account, code: hash(code), channel: 'link' })
      .execute();
    return { code, expiresIn: INVITE_HOUR };
  }

  /**
   * Spends a link's code: whose side to appear at. Where a block is in the way the code is spent all the same, for
   * nobody: a refusal that left it unspent would let a second account find out who blocks whom.
   */
  // shortcut: spent with the ticket, so a join refused or cut right after needs a new link; spend it from the game
  // server if that happens in practice
  private async spend(account: string, code: string): Promise<string | undefined> {
    const used = await sql<{ host: string }>`update social.invite i set uses = 1, updated_at = now()
      where i.code = ${hash(code)} and i.uses = 0 and i.account_id <> ${account}
        and i.created_at > now() - make_interval(secs => ${INVITE_HOUR})
        and exists (select from iam.account a where a.id = i.account_id and a.state in ('guest', 'active'))
      returning case when exists (select from iam.block b
        where (b.account_id, b.blocked_id) in ((i.account_id, ${account}), (${account}, i.account_id)))
        then gen_random_uuid() else i.account_id end as host`.execute(this.db.q);
    return used.rows[0]?.host;
  }

  /**
   * A short pass for the game server, good for one entry. `friend`: a link's code, asked with until the answer is not
   * `age`: the link waits while the newcomer says their date of birth.
   */
  async ticket(
    s: Session,
    friend?: string,
  ): Promise<{ ticket: string; expiresIn: number; guest: boolean; friend?: 'near' | 'gone' | 'age' }> {
    if (!this.key || !this.codes) throw new ServiceUnavailableException('login to the game is off: no ticket key');
    const p = await this.profile(s.account);
    if (p.years !== null && p.years < YOUNGEST) throw new ForbiddenException('too young');
    if (await activeSanction(this.db.q, s.account)) throw new ForbiddenException('suspended');
    const { age, declared } = this.describe(p);
    const near = friend && age === 'adult' ? await this.spend(s.account, friend) : undefined;
    const id = randomUUID();
    const ticket = signTicket(
      {
        account: s.account,
        player: p.player,
        name: p.display_name.slice(0, 40),
        // a guest's own code stays here: whoever stands near could follow them by it for months
        code: p.state === 'guest' ? this.codes.seal(s.account) : p.public_code,
        veil: p.state === 'guest' ? undefined : this.codes.seal(s.account),
        guest: p.state === 'guest',
        age,
        declared,
        id,
        ...(near && { near: nearMark(id, near) }),
        expires: Math.floor(Date.now() / 1000) + TICKET_SECONDS,
      },
      this.key,
    );
    const said = friend ? { friend: near ? ('near' as const) : declared ? ('gone' as const) : ('age' as const) } : {};
    return { ticket, expiresIn: TICKET_SECONDS, guest: p.state === 'guest', ...said };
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
export const Current = createParamDecorator(
  (_: unknown, c: ExecutionContext) => c.switchToHttp().getRequest<Authed>().session,
);

const TEN_MINUTES = 600_000;
const BIRTH = z.strictObject({ birthDate: z.iso.date() });
const TICKET = z.strictObject({ friend: z.string().max(40).optional() }).optional();
/** Seconds a friend's link lives. */
const INVITE_HOUR = 3600;
const SIGN_IN = z.strictObject({
  idToken: z.string().min(1).max(8192),
  /** The client gave the provider the SHA-256 of this as `nonce`: a token seen elsewhere is useless without it. */
  verifier: z.string().min(32).max(128),
});

/** A browser names the page that sends a POST. Another site must not spend its visitors' allowance. */
export function ownPage(req: FastifyRequest): void {
  const { origin } = req.headers;
  if (origin !== undefined && !process.env.API_CORS_ORIGINS?.split(',').includes(origin))
    throw new ForbiddenException('unknown origin');
}

@Controller()
export class AuthController {
  /** Per network, generous because mobile operators put many phones behind one address. */
  private readonly invites = new Limit(10, TEN_MINUTES);
  /** Accounts cost nothing, so the links of one network are counted too, and of the /48 one subscriber can hold. */
  private readonly invitesByNet = new Limit(100, TEN_MINUTES);
  private readonly invitesByWide = new Limit(300, TEN_MINUTES);
  private readonly guests = new Limit(Number(process.env.API_GUEST_LIMIT ?? 30), TEN_MINUTES);
  /** One subscriber can hold a whole IPv6 /48 of 65536 networks, so that is limited too. IPv4 never reaches it. */
  private readonly wide = new Limit(10 * Number(process.env.API_GUEST_LIMIT ?? 30), TEN_MINUTES);
  /** Against a crowd of addresses filling the database. */
  private readonly all = new Limit(Number(process.env.API_GUEST_LIMIT_ALL ?? 3000), TEN_MINUTES);
  /** No large network (IPv6 /32, IPv4 /16) takes more than a third of that, or two /48 could shut the door for all. */
  private readonly share = new Limit(Math.ceil(Number(process.env.API_GUEST_LIMIT_ALL ?? 3000) / 3), TEN_MINUTES);
  constructor(
    private readonly auth: Auth,
    private readonly tokens: IdTokens,
  ) {}

  /** With `Authorization` the sign-in is added to that account; a dead session is an error, not a new account. */
  @Post('auth/login/:provider')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async login(
    @Param('provider') provider: string,
    @Body({ schema: SIGN_IN }) body: z.infer<typeof SIGN_IN>,
    @Req() req: FastifyRequest,
  ) {
    const header = req.headers.authorization;
    const session = header === undefined ? undefined : await this.auth.session(header);
    const who = await this.tokens.subject(provider, body.idToken, body.verifier);
    return this.auth.login(who.provider, who.subject, session);
  }

  @Post('auth/guest')
  @Header('Cache-Control', 'no-store')
  guest(@Req() req: FastifyRequest) {
    ownPage(req);
    const room =
      this.guests.take(network(req.ip)) &&
      this.wide.take(network(req.ip, 48)) &&
      this.share.take(network(req.ip, 32)) &&
      this.all.take('');
    if (!room) throw new HttpException('too many new guests', 429);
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

  @Post('me/age')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  declareAge(@Current() session: Session, @Body({ schema: BIRTH }) body: z.infer<typeof BIRTH>) {
    return this.auth.declareAge(session, body.birthDate);
  }

  @Post('game/ticket')
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  ticket(@Current() session: Session, @Body({ schema: TICKET }) body: z.infer<typeof TICKET>) {
    return this.auth.ticket(session, body?.friend);
  }

  @Post('game/invite')
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  invite(@Current() session: Session, @Req() req: FastifyRequest) {
    const may =
      this.invites.take(session.account) &&
      this.invitesByNet.take(network(req.ip)) &&
      this.invitesByWide.take(network(req.ip, 48));
    if (!may) throw new HttpException('too many links', 429);
    return this.auth.invite(session);
  }
}
