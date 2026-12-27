import parser from 'body-parser'

/**
 * Parses incoming request bodies as JSON.
 * Populates `req.body` with the parsed object.
 */
export const ParserJSONMiddleware = parser.json({ limit: '256kb' })
