// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`), registered by src/integration.js
// with `gladys.onSceneAction(key, ...)`.
//
// `fields` arrive resolved and validated by the core; a `"source": "devices"`
// field is the chosen device external_id. Each handler resolves the declared
// `outputs`. A failed capture is an output (`captured: false`), not an error:
// a scene action is never a condition, the scene author gates on the output.
// Never fire a scene event from here: a scene bound to it would loop.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'scenes' });

export const SCENE_ACTIONS = {
  // Capture a fresh image of one camera and publish it: the dashboard camera
  // widget and the core's "send camera image" action then use it.
  async take_snapshot(app, { fields }) {
    logger.info(`Scene action take_snapshot <- ${fields.camera}`);
    const channel = app.channelOf(fields.camera);
    if (channel === null) {
      throw new Error(`Unknown Swann camera: ${fields.camera}`);
    }
    try {
      await app.captureAndPublish(channel);
      return { captured: true };
    } catch (err) {
      logger.warn(`take_snapshot failed on channel ${channel}: ${err.message}`);
      return { captured: false };
    }
  },

  // Refresh the image of every camera; tell how many answered.
  async refresh_cameras(app) {
    logger.info('Scene action refresh_cameras');
    const { online, total } = await app.refreshAll();
    return { online_count: online, offline_count: total - online };
  },
};
