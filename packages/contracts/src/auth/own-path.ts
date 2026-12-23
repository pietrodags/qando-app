import * as z from 'zod';

/**
 * A path of qando's own site: its first slash is not followed by another or by a backslash, which
 * browsers read as another host, not even past tabs and line breaks, which they drop.
 */
export const ownPathSchema = z.string().regex(/^\/(?![\t\n\r]*[/\\])/);
