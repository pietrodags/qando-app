import { startFakeGoogle } from '@qando/api/fake-google';
import { googlePort } from './google.js';

await startFakeGoogle(googlePort);
