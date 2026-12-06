/**
 * Cloudflare Worker Entrypoint.
 */

import {
  clearWorkerCache,
  handleWidgetRequest,
} from './controllers/widgetApiController.js';

export { clearWorkerCache, handleWidgetRequest };

export default {
  async fetch(request) {
    return handleWidgetRequest(request);
  },
};
