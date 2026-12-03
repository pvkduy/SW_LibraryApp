import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

const envFile = 'src/supabase/.env.local';
const args = ['functions', 'serve', '--workdir', 'src', '--no-verify-jwt'];

if (existsSync(envFile)) {
  args.push('--env-file', envFile);
}

args.push(...process.argv.slice(2));

const isWindows = process.platform === 'win32';
const command = isWindows ? 'cmd.exe' : 'supabase';
const commandArgs = isWindows ? ['/d', '/s', '/c', 'supabase', ...args] : args;

const child = spawn(command, commandArgs, { stdio: 'inherit' });

child.on('error', (error) => {
  console.error(error.message);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
