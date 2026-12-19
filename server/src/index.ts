import { appConfig } from './config.js';
import { createApp } from './app.js';

const port = Number.parseInt(appConfig('PORT', '3000'), 10) || 3000;
const app = createApp();

app.listen(port, '0.0.0.0', () => {
  console.log(`AzureKiln Link server listening on http://0.0.0.0:${port}`);
});
