/** URI query parameters from other drivers (Prisma-style) that mysql2 does not know and only warns about. */
const FOREIGN_URI_PARAMS = ['sslmode', 'schema']

/**
 * Connection options every mysql2 pool or connection must be created with.
 *
 * MySQL 9 authenticates with caching_sha2_password, which over a connection without TLS needs the server's RSA public key
 * whenever the server's auth cache is cold (after every MySQL restart). mysql2 refuses to fetch it unless
 * `allowPublicKeyRetrieval` is set, and the api then crash-loops. The option is set here, in code, so a URI cannot drop it.
 * The MySQL server sits on a private compose network, never on a public one.
 */
export function mysqlConnectionOptions(uri: string): { uri: string; allowPublicKeyRetrieval: true } {
	if (!uri) return { uri, allowPublicKeyRetrieval: true }
	const parsed = new URL(uri)
	for (const param of FOREIGN_URI_PARAMS) parsed.searchParams.delete(param)
	return { uri: parsed.toString(), allowPublicKeyRetrieval: true }
}

/**
 * Most connections one process of each service may open. MySQL refuses everybody, visitors included, once its
 * `max_connections` is reached, while a full pool only makes a query wait its turn. The sum over all replicas, doubled for
 * the minutes of a deploy, must leave room for the backup and an operator.
 */
const POOL_SIZE = { api: 8, mcp: 5 }

/** Options every service creates its mysql2 pool with. */
export function mysqlPoolOptions(service: keyof typeof POOL_SIZE, uri: string): ReturnType<typeof mysqlConnectionOptions> & { connectionLimit: number } {
	return { ...mysqlConnectionOptions(uri), connectionLimit: POOL_SIZE[service] }
}
