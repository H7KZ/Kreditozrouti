import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const script = path.resolve(import.meta.dirname, '../../../../scripts/migration-lint.mjs')
let folder = ''

/** Every case starts a Node process that loads the TypeScript compiler: half a second on an idle computer, many on a busy one. */
const PROCESS_LIMIT_MS = 60_000
vi.setConfig({ testTimeout: 2 * PROCESS_LIMIT_MS + 5000 })

beforeEach(() => {
	folder = mkdtempSync(path.join(tmpdir(), 'migration-lint-'))
})
afterEach(() => {
	rmSync(folder, { recursive: true })
})

/** Checks one migration whose `up` holds the statements, and returns the exit code. */
function lint(up: string, { outside = '', name = '20270101000000_example' } = {}): number | null {
	writeFileSync(
		path.join(folder, `${name}.ts`),
		`${outside}\nexport async function up(db: Kysely<any>) {\n${up}\n}\nexport async function down(db) { await db.schema.dropTable('t').execute() }`
	)
	const { status, error } = spawnSync(process.execPath, [script, folder], { timeout: PROCESS_LIMIT_MS })
	if (error) throw error
	return status
}

describe('the migration check refuses', () => {
	it.each([
		"await db.schema.dropTable('t').execute()",
		"await db.schema.alterTable('t').dropColumn('c').execute()",
		"await db.schema.alterTable('t').dropConstraint('c').execute()",
		"await db.schema.alterTable('t').renameTo('u').execute()",
		"await db.schema.alterTable('t').modifyColumn('c', 'integer').execute()",
		"await db.schema.alterTable('t').alterColumn('c', col => col.setNotNull()).execute()",
		"await renameColumnSafe(db, 't', 'a', 'b')",
		"await dropIndexSafe(db, 'i', 't')",
		"await utils.dropIndexSafe(db, 'i', 't')",
		"await db.deleteFrom('t').execute()"
	])('%s', up => expect(lint(up)).toBe(1))

	it.each([
		'ALTER TABLE t DROP COLUMN c',
		'ALTER TABLE t DROP c',
		'ALTER TABLE t MODIFY c INT',
		'alter table t change a b int',
		'ALTER TABLE t\n RENAME COLUMN a TO b',
		'ALTER TABLE t RENAME u',
		'ALTER TABLE t ALTER COLUMN c SET DEFAULT 1',
		'ALTER TABLE t CONVERT TO CHARACTER SET latin1',
		'TRUNCATE TABLE t',
		'TRUNCATE t',
		'DELETE FROM t WHERE id = 1',
		'REPLACE INTO t VALUES (1)',
		'ALTER TABLE t ADD COLUMN c INT NOT NULL',
		'ALTER TABLE t ADD c DECIMAL(5, 2) NOT NULL, ADD d INT NOT NULL DEFAULT 0',
		'ALTER TABLE t ADD COLUMN (c INT DEFAULT 1, d VARCHAR(10) NOT NULL)'
	])('raw SQL: %s', statement => {
		expect(lint(`await sql\`${statement}\`.execute(db)`)).toBe(1)
		expect(lint(`await sql.raw(${JSON.stringify(statement)}).execute(db)`)).toBe(1)
	})

	it.each([
		"await db.schema.alterTable('t').addColumn('c', 'integer', col => col.notNull()).execute()",
		"await addColumnSafe(db, 't', 'c', 'INT NOT NULL')",
		'await addColumnSafe(db, table, name, `VARCHAR(${size}) NOT NULL`)'
	])('a required column without a default: %s', up => expect(lint(up)).toBe(1))

	it('a table name that is filled in', () => {
		expect(lint('await sql`ALTER TABLE ${sql.table(name)} DROP ${sql.ref(column)}`.execute(db)')).toBe(1)
	})

	it('what a function next to `up` does', () => {
		expect(lint('await cleanup(db)', { outside: "const cleanup = (db: Kysely<any>) => db.schema.dropTable('t').execute()" })).toBe(1)
	})
})

describe('the migration check accepts', () => {
	it.each([
		"await db.schema.createTable('t').addColumn('id', 'integer', col => col.primaryKey()).addColumn('c', 'integer', col => col.notNull()).execute()",
		"await db.schema.alterTable('t').addColumn('c', 'integer', col => col.notNull().defaultTo(0)).execute()",
		"await db.schema.alterTable('t').addColumn('c', 'integer').execute()",
		"await addColumnSafe(db, 't', 'c', 'JSON NULL')",
		"await addColumnSafe(db, 't', 'c', 'INT NOT NULL DEFAULT 0')",
		"await createIndexSafe(db, 'i', 't', ['c'])",
		'await sql`ALTER TABLE t ADD CONSTRAINT f FOREIGN KEY (c) REFERENCES u (id) ON DELETE CASCADE`.execute(db)',
		'await sql`UPDATE t SET c = TRUNCATE(d, 2) WHERE d IS NOT NULL`.execute(db)',
		"// A later release may DROP c.\nconst seen = new Set(['changed_at'])\nseen.delete('changed_at')"
	])('%s', up => expect(lint(up)).toBe(0))

	it('an exception that says why', () => {
		expect(lint("await dropIndexSafe(db, 'i', 't')", { outside: '// migration-lint: allow-destructive only loosens a constraint' })).toBe(0)
	})

	it('migrations from before the rule', () => {
		expect(lint("await db.schema.dropTable('t').execute()", { name: '20260101000000_old' })).toBe(0)
	})
})
