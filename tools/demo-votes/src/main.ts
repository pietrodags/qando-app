// `npm run demo:votes -- <voting link> [--names "…"] [--people N] [--gana N]`: fills an event with
// the demonstration's votes. Only hands the run the command line, the network, the terminal and
// the time.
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
