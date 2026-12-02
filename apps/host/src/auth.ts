import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import os from 'node:os';
import type { Actor, Session, User, UserRole } from '@review-workspace/schema';
import type { WorkspaceStore } from './store.js';

export const SESSION_COOKIE = 'rw_session';
const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
const LOOPBACK_ADDRESS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** The person at the host machine, who needs no sign-in. */
export function localOwner(): User {
  let name = 'Owner';
  try {
    name = os.userInfo().username || name;
  } catch {
    // Some sandboxes have no passwd entry; keep the default.
  }
  return { id: 'local', name, role: 'owner', createdAt: new Date(0).toISOString() };
}

export function actorFor(user: User): Actor {
  return { kind: 'human', userId: user.id, name: user.name };
}

function cookie(request: IncomingMessage, name: string): string | undefined {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return decodeURIComponent(value.join('='));
  }
  return undefined;
}

export function bearer(request: IncomingMessage): string | undefined {
  const header = request.headers.authorization;
  return header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
}

/** A request from this machine, addressed to this machine by a loopback name (so DNS rebinding cannot pose as it). */
export function isLocalRequest(request: IncomingMessage): boolean {
  return LOOPBACK_ADDRESS.has(request.socket.remoteAddress ?? '') && LOOPBACK_HOST.test(request.headers.host ?? '');
}

export interface ResolvedSession extends Session {
  /** True when a sign-in cookie or user token authenticated the request. */
  viaToken: boolean;
}

/**
 * Team access. Each person has a user record and one or more tokens (stored
 * only as hashes). A browser signs in once with a token and receives an
 * HttpOnly, SameSite=Strict cookie. The person at the host machine is the
 * owner and needs no sign-in, which keeps solo use friction-free.
 */
export class AuthService {
  private readonly owner = localOwner();

  constructor(private readonly store: WorkspaceStore) {}

  resolve(request: IncomingMessage): ResolvedSession | undefined {
    const token = cookie(request, SESSION_COOKIE) ?? bearer(request);
    if (token) {
      const user = this.userForToken(token);
      if (user) return { user, local: false, viaToken: true };
    }
    if (isLocalRequest(request)) return { user: this.owner, local: true, viaToken: false };
    return undefined;
  }

  userForToken(token: string): User | undefined {
    if (!/^rw_[a-f0-9]{48}$/.test(token)) return undefined;
    const hashed = hashToken(token);
    const user = this.store.userForToken(hashed);
    // The lookup is by hash; compare again in constant time for good measure.
    return user && timingSafeEqual(Buffer.from(hashed), Buffer.from(hashToken(token))) ? user : undefined;
  }

  listUsers(): User[] {
    return this.store.listUsers();
  }

  /** Create a user and return their first token. The token is shown once and never stored in clear. */
  createUser(name: unknown, role: unknown = 'member'): { user: User; token: string } {
    const clean = typeof name === 'string' ? name.trim() : '';
    if (!/^[\p{L}\p{N} ._-]{1,40}$/u.test(clean)) throw new Error('A name is 1–40 letters, digits, spaces, dots, dashes, or underscores.');
    if (role !== 'member' && role !== 'owner') throw new Error('Role must be owner or member.');
    if (this.store.listUsers().some((user) => user.name.toLowerCase() === clean.toLowerCase())) throw new Error('A user with that name already exists.');
    const user: User = { id: randomUUID(), name: clean, role: role as UserRole, createdAt: new Date().toISOString() };
    this.store.saveUser(user);
    return { user, token: this.issueToken(user.id) };
  }

  /** Revoke every token a user holds and issue a fresh one. */
  rotateToken(userId: string): string {
    if (!this.store.listUsers().some((user) => user.id === userId)) throw new Error('User not found.');
    this.store.revokeUserTokens(userId);
    return this.issueToken(userId);
  }

  removeUser(userId: string): boolean {
    return this.store.deleteUser(userId);
  }

  private issueToken(userId: string): string {
    const token = `rw_${randomBytes(24).toString('hex')}`;
    this.store.addUserToken(hashToken(token), userId);
    return token;
  }
}
