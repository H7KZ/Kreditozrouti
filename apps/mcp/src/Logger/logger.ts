import pino from 'pino'
import { createLogger } from '@kreditozrouti/logger'
import Config from '@mcp/Config/Config'

/** In stdio mode stdout carries the protocol, so a log line there would break the connection. */
const STDOUT = 1
const STDERR = 2

export const logger = createLogger({ service: 'mcp', env: Config.nodeEnv }, pino.destination(process.argv.includes('--stdio') ? STDERR : STDOUT))
logger.level = Config.logLevel
