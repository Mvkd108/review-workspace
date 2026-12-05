#!/usr/bin/env node
// Must stay first. Node loads builtin modules while linking the import graph,
// before any user module evaluates, so the filter has to be installed before
// anything reaching node:sqlite is imported. That is why the store, service, and
// server below are loaded dynamically rather than at the top of this file: it
// also means --help and --version never open a database at all.
import './quiet-sqlite-warning.js';
import { spawn } from 'node:child_process';
import { parseArgs } from './cli-options.js';

function openBrowser(url: string): void {
  const command = process.platform === 'win32' ? 'cmd.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true, shell: false }).unref();
}

async function main(): Promise<void> {
  // The desktop app starts the host on Electron's binary in Node mode. Agents and
  // the commands they run must not inherit that switch (it would break any
  // Electron app they launch); the MCP bridge is given it explicitly instead.
  delete process.env.ELECTRON_RUN_AS_NODE;
  const options = parseArgs(process.argv.slice(2));

  const [{ WorkspaceStore }, { WorkspaceService }, { startServer }] = await Promise.all([
    import('./store.js'),
    import('./workspace-service.js'),
    import('./server.js'),
  ]);

  const service = new WorkspaceService(new WorkspaceStore(options.dataDirectory));
  // Serve the shell before the first Git pass so the UI is available within the
  // two-second shell target; reconciliation publishes partial snapshots.
  const server = await startServer(service, '127.0.0.1', options.port);
  try {
    await service.start();
  } catch (error) {
    await server.close();
    throw error;
  }
  console.log(`Review Workspace is ready at ${server.url}`);
  console.log(`Host-owned data: ${options.dataDirectory}`);
  if (options.lan) {
    console.log('Listening on every interface. Teammates sign in with a token from `review-workspace users add NAME`.');
    console.log('Traffic is plain HTTP: use a trusted network or a VPN such as Tailscale.');
  }
  if (options.open) openBrowser(server.url);

  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await server.close();
    await service.stop();
  };
  process.once('SIGINT', () => void stop().finally(() => process.exit(0)));
  process.once('SIGTERM', () => void stop().finally(() => process.exit(0)));
}

type Auth = InstanceType<typeof import('./auth.js').AuthService>;

function runUsersCommand(auth: Auth, args: string[]): void {
  const [action, name] = args;
  const find = () => {
    const user = auth.listUsers().find((item) => item.name.toLowerCase() === (name ?? '').toLowerCase());
    if (!user) throw new Error(`No user named ${name ?? ''}.`);
    return user;
  };
  if (action === 'list' || action === undefined) {
    const users = auth.listUsers();
    if (users.length === 0) console.log('No users yet. Add one with: review-workspace users add NAME');
    for (const user of users) console.log(`${user.name}\t${user.role}\t${user.createdAt}`);
  } else if (action === 'add') {
    const { user, token } = auth.createUser(name, args.includes('--owner') ? 'owner' : 'member');
    console.log(`Added ${user.name} (${user.role}). Their sign-in token, shown once:\n\n  ${token}\n`);
  } else if (action === 'remove') {
    auth.removeUser(find().id);
    console.log(`Removed ${name}. Their tokens no longer work.`);
  } else if (action === 'token') {
    console.log(`New token for ${name}; older ones are revoked:\n\n  ${auth.rotateToken(find().id)}\n`);
  } else {
    throw new Error('Usage: review-workspace users add NAME [--owner] | list | remove NAME | token NAME');
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
