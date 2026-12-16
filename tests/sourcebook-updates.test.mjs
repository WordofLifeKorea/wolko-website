import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createUpdateServer } from '../nas/sourcebook-updates/server.mjs';

test('update server serves release files only, with ranges', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rel-'));
  writeFileSync(join(dir, 'latest.yml'), 'version: 0.1.0\n');
  writeFileSync(join(dir, 'app.exe'), '0123456789');
  writeFileSync(join(dir, 'secret.txt'), 'no');
  const srv = createUpdateServer({ directory: dir }).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    assert.equal(await (await fetch(`${base}/latest.yml`)).text(), 'version: 0.1.0\n');
    const r = await fetch(`${base}/app.exe`, { headers: { Range: 'bytes=2-4' } });
    assert.equal(r.status, 206);
    assert.equal(await r.text(), '234');
    assert.equal((await fetch(`${base}/secret.txt`)).status, 404);
    assert.equal((await fetch(`${base}/..%2Fetc%2Fpasswd.yml`)).status, 404);
    assert.equal((await fetch(`${base}/latest.yml`, { method: 'POST' })).status, 405);
  } finally { srv.close(); }
});
