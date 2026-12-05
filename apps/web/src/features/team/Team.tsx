import { BrandMark } from '../../brand/BrandMark';
import { useEffect, useState, type FormEvent } from 'react';
import type { User, UserRole } from '@review-workspace/schema';
import { useApi } from '../../components/ApiContext';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { FieldError } from '../../components/ErrorBanner';
import '../registration/registration.css';
import './team.css';

/** Sign-in for teammates reaching the host over the network. The person at the host machine never sees this. */
export function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const api = useApi();
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.signIn(token.trim());
      onSignedIn();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  return <main className="sign-in">
    <form className="stack-form sign-in-card" onSubmit={submit}>
      <span aria-hidden="true"><BrandMark /></span>
      <h1>Sign in to Review Workspace</h1>
      <p>Paste the token the owner gave you. It was printed by <code>review-workspace users add</code> or shown once in the Team dialog.</p>
      <label>Token <input value={token} onChange={(event) => setToken(event.target.value)} autoFocus autoComplete="off" spellCheck={false} placeholder="rw_…" /></label>
      {error && <FieldError>{error}</FieldError>}
      <Button variant="primary" type="submit" disabled={busy || !token.trim()}>Sign in</Button>
    </form>
  </main>;
}

/** Owner-only team management: add people, rotate or revoke their tokens. */
export function TeamDialog({ onClose }: { onClose: () => void }) {
  const api = useApi();
  const [users, setUsers] = useState<User[]>([]);
  const [name, setName] = useState('');
  const [role, setRole] = useState<UserRole>('member');
  const [issued, setIssued] = useState<{ name: string; token: string } | null>(null);
  const [error, setError] = useState('');
  const load = async () => {
    try {
      setUsers(await api.users());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const guard = async (action: () => Promise<void>) => {
    setError('');
    try {
      await action();
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const add = (event: FormEvent) => {
    event.preventDefault();
    void guard(async () => {
      const created = await api.createUser(name.trim(), role);
      setIssued({ name: created.user.name, token: created.token });
      setName('');
    });
  };
  return <Dialog onClose={onClose} labelledBy="team-title">
    <p className="eyebrow">Team</p>
    <h2 id="team-title">People on this workspace</h2>
    <p className="dialog-copy">Teammates reach this host when it runs with <code>--lan</code>, and sign in with a token. Everything they and their agents do is attributed on the project boards. Tokens are shown once; rotate one to revoke the old.</p>
    {issued && <div className="issued-token" role="status">
      <strong>Token for {issued.name}</strong>
      <code>{issued.token}</code>
      <span>Copy it now and send it privately. It will not be shown again.</span>
    </div>}
    <ul className="team-list">
      {users.length === 0 && <li className="team-empty">No teammates yet.</li>}
      {users.map((user) => (
        <li key={user.id}>
          <span><strong>{user.name}</strong> <span className="team-role">{user.role}</span></span>
          <span className="team-actions">
            <Button variant="secondary" size="small" onClick={() => void guard(async () => setIssued({ name: user.name, token: (await api.rotateUserToken(user.id)).token }))}>New token</Button>
            <Button variant="secondary" size="small" onClick={() => void guard(() => api.removeUser(user.id))}>Remove</Button>
          </span>
        </li>
      ))}
    </ul>
    <form className="team-add" onSubmit={add}>
      <label>Name <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Ada" /></label>
      <label>Role
        <select value={role} onChange={(event) => setRole(event.target.value as UserRole)}><option value="member">Member</option><option value="owner">Owner</option></select>
      </label>
      <Button variant="primary" type="submit" disabled={!name.trim()}>Add person</Button>
    </form>
    {error && <FieldError>{error}</FieldError>}
  </Dialog>;
}
