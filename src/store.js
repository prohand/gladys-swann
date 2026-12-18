// -----------------------------------------------------------------------------
// Small persistent store under /data, the one writable volume of the container.
//
// It remembers the id chosen for each recorder address: the external ids of
// the cameras are built on it, and they must never change — even if ONVIF
// answers on one start (serial number) and not on the next one.
// -----------------------------------------------------------------------------

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'store' });

const FILE_NAME = 'swann.json';

export function createStore(directory = process.env.DATA_DIR ?? '/data') {
  const path = join(directory, FILE_NAME);
  let cache = null;

  async function load() {
    if (cache) {
      return cache;
    }
    try {
      cache = JSON.parse(await readFile(path, 'utf8'));
    } catch {
      cache = {};
    }
    cache.recorders ??= {};
    return cache;
  }

  async function save() {
    try {
      await mkdir(directory, { recursive: true });
      await writeFile(path, JSON.stringify(cache, null, 2));
    } catch (err) {
      // Not fatal: the ids still derive from the same serial or address.
      logger.warn(`Could not write ${path}: ${err.message}`);
    }
  }

  return {
    async getRecorderId(host) {
      return (await load()).recorders[host.toLowerCase()] ?? null;
    },
    async setRecorderId(host, id) {
      (await load()).recorders[host.toLowerCase()] = id;
      await save();
    },
  };
}

/** In-memory store, for the tests. */
export function createMemoryStore(initial = {}) {
  const recorders = { ...initial };
  return {
    recorders,
    async getRecorderId(host) {
      return recorders[host.toLowerCase()] ?? null;
    },
    async setRecorderId(host, id) {
      recorders[host.toLowerCase()] = id;
    },
  };
}
