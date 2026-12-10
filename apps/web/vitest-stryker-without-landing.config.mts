import { mergeConfig } from 'vitest/config';
import whole from './vitest-stryker.config.mts';

export default mergeConfig(whole, { test: { exclude: ['spec-app-features-landing-*.js'] } });
