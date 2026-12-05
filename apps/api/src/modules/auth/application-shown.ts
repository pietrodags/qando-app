export interface ApplicationShown {
  readonly name: string;
  readonly host: string;
}

/**
 * `address` is where the application's document is published, which is what it names itself
 * by, and `stored` the name that document gave, as Better Auth stored it. The consent page and
 * "Apps conectadas" name it alike.
 */
export function applicationShown(address: string, stored: string | null): ApplicationShown {
  const { host } = new URL(address);
  return { name: stored ?? host, host };
}
