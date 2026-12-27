import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const SCRIPT = path.join(import.meta.dirname, '../../serve.sh').replaceAll('\\', '/')
let folder: string
beforeEach(() => {
	folder = mkdtempSync(path.join(tmpdir(), 'serve-')).replaceAll('\\', '/')
})
afterEach(() => rmSync(folder, { recursive: true }))

// The signal is sent from inside the shell: Windows has none to send to another process.
// It takes 3 seconds, and at most 15 when the signal is lost. The rest of the limit is for starting processes on a busy machine.
it('keeps serving for a while after the container is told to stop, and says so', { timeout: 60_000 }, async () => {
	writeFileSync(`${folder}/stopping`, '')
	// Perl, because a shell cannot react to SIGQUIT when it was started in the background, and nginx can.
	writeFileSync(
		`${folder}/server.sh`,
		`#!/usr/bin/env perl
$| = 1;
$SIG{QUIT} = sub { print "server stops\\n"; exit 0 };
print "started: @ARGV\\n";
print "left over\\n" if -e '${folder}/stopping';
sleep 1;
kill 'TERM', getppid;
for (1 .. 100) { select undef, undef, undef, 0.1; next if $said || !-e '${folder}/stopping'; $said = 1; print "still serving\\n" }
`,
		{ mode: 0o755 }
	)
	const child = spawn('sh', [SCRIPT, 'nginx', '-g', 'daemon off;'], {
		env: { PATH: process.env.PATH, ENTRYPOINT: `${folder}/server.sh`, STOPPING_FILE: `${folder}/stopping`, DRAIN_SECONDS: '2' }
	})
	let output = ''
	child.stdout.on('data', chunk => (output += chunk))
	const code = await new Promise(resolve => child.once('exit', resolve))
	await vi.waitFor(() => expect(output).toContain('server stops'))
	expect(output.trim().split(/\r?\n/)).toEqual(['started: nginx -g daemon off;', 'still serving', 'server stops'])
	expect(code).toBe(0)
	expect(existsSync(`${folder}/stopping`)).toBe(true)
})
