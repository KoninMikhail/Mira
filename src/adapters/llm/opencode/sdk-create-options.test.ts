import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sdkCreateOptions } from './sdk-create-options.ts';

test('sdk host options disable project discovery, claude, and the file watcher', () => {
  assert.deepEqual(sdkCreateOptions('/tmp/x'), {
    config: { directory: '/tmp/x', project: false, claude: false },
    instructions: { claude: false },
    fs: { filewatcher: false },
  });
});
