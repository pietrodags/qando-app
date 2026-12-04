// `npm run demo:votes -- <voting link> [--names "…"] [--people N] [--gana N]`: fills an event with
// the demonstration's votes.
import { demoVotes } from './demo-votes.ts';

process.exitCode = await demoVotes(process.argv.slice(2), {
  fetch: (url, init) => fetch(url, init),
  print: (line) => {
    console.log(line);
  },
  wait: (milliseconds) =>
    new Promise((resolve) => {
      setTimeout(resolve, milliseconds);
    }),
});
