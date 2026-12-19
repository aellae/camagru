import { loadEnv, loadConfig } from './core/env.js';
import { createApp } from './app.js';

loadEnv();
const cfg = loadConfig();
const app = createApp(cfg);
app.server.listen(cfg.port);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => app.close().then(() => process.exit(0)));
}
