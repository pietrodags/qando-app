import pg from 'pg';
import { createDatabase } from './db/database.js';
import { voterFingerprints } from './modules/participations/voter-fingerprints.js';
import { voterTokens } from './modules/participations/voter-tokens.js';
import { deleteParticipant } from './retention/participant-deletion.js';
import {
  describeDeletion,
  readScriptArguments,
  usage,
} from './retention/participant-deletion-script.js';

const read = readScriptArguments(process.argv.slice(2));
if ('problem' in read) {
  console.error(`${read.problem}\n\n${usage}`);
  process.exit(1);
}
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is not set: no database to delete the vote from');
  process.exit(1);
}

const secret = process.env.BETTER_AUTH_SECRET ?? '';
if (!('name' in read.request) && !secret) {
  console.error('BETTER_AUTH_SECRET is not set: an edit link and an email are only known by it');
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
try {
  const deletion = await deleteParticipant(
    createDatabase(pool),
    { ...read.request, voterTokens: voterTokens(secret), fingerprintOf: voterFingerprints(secret) },
    read.confirmed,
  );
  console.log(describeDeletion(read.request, deletion));
} finally {
  await pool.end();
}
