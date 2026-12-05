export function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      'DATABASE_URL is not set: the features store their events in the API database ' +
        '(e.g. DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npm run e2e)',
    );
  }
  return url;
}
