import * as z from 'zod';

/** A UUID in either letter case, read in lower case as it is stored and answered. */
export const idSchema = z.uuid().toLowerCase();
