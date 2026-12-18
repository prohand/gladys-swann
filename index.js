// -----------------------------------------------------------------------------
// Entry point of the Swann integration for Gladys Assistant.
//
// SDK wiring only: the handlers are registered by src/integration.js BEFORE
// connect(). The SDK reads GLADYS_HOST_API_URL, GLADYS_INTEGRATION_TOKEN and
// GLADYS_INTEGRATION_SELECTOR from the environment the supervisor provides.
// -----------------------------------------------------------------------------

import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import { setupIntegration } from './src/integration.js';

const gladys = new GladysIntegration();
const app = setupIntegration(gladys);

// SIGTERM/SIGINT from the supervisor: release the ONVIF subscription, then
// the SDK disconnects cleanly and exits with code 0.
gladys.handleShutdown(async (signal) => {
  logger.info(`Received ${signal} -> graceful shutdown`);
  await app.stop();
});

logger.info('Starting the Swann integration...');
gladys.connect().catch((err) => {
  logger.error('Initial connection failed', err);
  process.exit(1);
});
