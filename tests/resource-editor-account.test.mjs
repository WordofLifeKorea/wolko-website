// Resource & Media 편집 담당 계정(RESOURCE_EDITOR_EMAILS): 관리자 권한 없이 항목 · 폴더 · 파일을 관리자처럼 다룬다.
// 관리자 전용으로 남는 것(선교사 검토 체크, 교재 배포 표시)은 여전히 막힌다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { onRequestPost as uploadFile, onRequestPut as editFile, onRequestDelete as deleteFile } from '../functions/api/portal/resource-file.js';
import { onRequestGet as listResources, onRequestPost as createItem, onRequestPut as updateItem, onRequestDelete as deleteItem } from '../functions/api/portal/resources.js';
import { onRequestPost as addFolder, onRequestPut as renameFolder, onRequestDelete as deleteFolder } from '../functions/api/portal/resource-folder.js';
import { onRequestPost as publishMaterial } from '../functions/api/portal/material-publish.js';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';
import { KV_KEY, RESOURCE_EDITOR_EMAILS, canEditResources } from '../functions/lib/portalResources.js';

function env() {
  const store = new Map(), metadata = new Map();
  store.set(KV_KEY, JSON.stringify({ items: [{ id: 'r1', title: 'Lesson', createdBy: 'hkim3@wol.org', folders: [{ id: 'd1', name: 'Old' }],
    files: [{ id: 'f1', fileName: 'old.pdf', fileType: 'application/pdf', uploadedBy: 'hkim3@wol.org' }] }], updatedAt: 'x' }));
  store.set('hub:account:ychan@wol.org', JSON.stringify({ email: 'ychan@wol.org', name: '최예찬', status: 'approved' }));
  return {
    ADMIN_PASSWORD: 'secret',
    CAMP_KV: {
      async get(k, t) { const v = store.get(k); if (v == null) return null; return t === 'json' ? JSON.parse(v) : v; },
      async getWithMetadata(k) { const v = store.get(k); return { value: v ?? null, metadata: metadata.get(k) || null }; },
      async put(k, v, options) { store.set(k, v); metadata.set(k, options?.metadata); },
      async delete(k) { store.delete(k); },
      async list() { return { keys: [], list_complete: true }; },
    },
  };
}
const call = (fn, e, token, { method = 'POST', body, query = '' } = {}) => fn({ env: e, request: new Request('https://wolko.org/api/portal/x' + query, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }) });
const upload = { id: 'r1', fileName: 'new.txt', fileType: 'text/plain', fileData: 'data:text/plain;base64,' + btoa('hello') };

test('편집 담당 명단에 최예찬 계정이 있고, 대소문자 · 공백과 상관없이 알아본다', () => {
  assert.ok(RESOURCE_EDITOR_EMAILS.includes('ychan@wol.org'));
  assert.equal(canEditResources({ email: ' YChan@wol.org ', role: 'counselor' }), true);
  assert.equal(canEditResources({ email: 'member@wol.org', role: 'counselor' }), false);
  assert.equal(canEditResources({ email: 'x@wol.org', role: 'admin' }), true);
  assert.equal(canEditResources(null), false);
});

test('편집 담당 계정: 관리자는 아니지만 항목 · 폴더 · 파일을 만들고 고치고 지운다(남이 만든 것도)', async () => {
  const e = env();
  const editor = await createHubSessionToken(e.ADMIN_PASSWORD, 'ychan@wol.org', 'counselor');

  const list = await (await call(listResources, e, editor, { method: 'GET' })).json();
  assert.equal(list.canWrite, false, '관리자 표시는 그대로 없음');
  assert.equal(list.canEdit, true, '항목 추가 · 수정 버튼이 보인다');

  assert.equal((await call(createItem, e, editor, { body: { item: { title: 'New video' } } })).status, 200, '새 항목');
  assert.equal((await call(updateItem, e, editor, { method: 'PUT', body: { id: 'r1', item: { title: 'Lesson (renamed)' } } })).status, 200, '남이 만든 항목 고치기');
  assert.equal((await call(addFolder, e, editor, { body: { id: 'r1', name: 'Videos' } })).status, 200, '폴더 만들기');
  assert.equal((await call(renameFolder, e, editor, { method: 'PUT', body: { id: 'r1', folderId: 'd1', name: 'Renamed' } })).status, 200, '폴더 이름 바꾸기');
  assert.equal((await call(uploadFile, e, editor, { body: upload })).status, 200, '파일 올리기');
  assert.equal((await call(uploadFile, e, editor, { body: { ...upload, fileId: 'f1' } })).status, 200, '남이 올린 파일 교체');
  assert.equal((await call(editFile, e, editor, { method: 'PUT', body: { id: 'r1', fileId: 'f1', fileName: 'renamed.txt' } })).status, 200, '파일 이름 바꾸기');
  assert.equal((await call(editFile, e, editor, { method: 'PUT', body: { id: 'r1', fileId: 'f1', folderId: 'd1', category: 'original' } })).status, 200, '파일 옮기기');
  assert.equal((await call(deleteFile, e, editor, { method: 'DELETE', query: '?id=r1&fileId=f1' })).status, 200, '남이 올린 파일 지우기');
  // 폴더 지우기는 누구든 자기 비밀번호를 한 번 더 넣어야 한다 — 권한(403)은 통과하고 비밀번호를 묻는다
  const folderDel = await call(deleteFolder, e, editor, { method: 'DELETE', query: '?id=r1&folderId=d1' });
  assert.equal(folderDel.status, 400, '폴더 지우기: 권한 통과, 비밀번호 확인 단계');
  assert.equal((await folderDel.json()).error, '비밀번호를 입력해 주세요.');
  assert.equal((await call(deleteItem, e, editor, { method: 'DELETE', query: '?id=r1' })).status, 200, '남이 만든 항목 지우기');
});

test('편집 담당 계정도 선교사 검토 체크와 교재 배포 표시는 못 한다(관리자 전용)', async () => {
  const e = env();
  const editor = await createHubSessionToken(e.ADMIN_PASSWORD, 'ychan@wol.org', 'counselor');
  assert.equal((await call(editFile, e, editor, { method: 'PUT', body: { id: 'r1', fileId: 'f1', reviewerSlug: 'x' } })).status, 403);
  assert.equal((await call(publishMaterial, e, editor, { body: { itemId: 'r1', fileId: 'f1', on: true } })).status, 403);
});

test('일반 멤버는 여전히 항목 · 폴더를 만들거나 파일을 바꿀 수 없다', async () => {
  const e = env();
  const member = await createHubSessionToken(e.ADMIN_PASSWORD, 'member@wol.org', 'counselor');
  const list = await (await call(listResources, e, member, { method: 'GET' })).json();
  assert.equal(list.canEdit, false);
  assert.equal((await call(createItem, e, member, { body: { item: { title: 'New' } } })).status, 403);
  assert.equal((await call(addFolder, e, member, { body: { id: 'r1', name: 'X' } })).status, 403);
  assert.equal((await call(deleteFile, e, member, { method: 'DELETE', query: '?id=r1&fileId=f1' })).status, 403);
  assert.equal((await call(uploadFile, e, member, { body: { ...upload, fileId: 'f1' } })).status, 403, '교체');
  assert.equal((await call(editFile, e, member, { method: 'PUT', body: { id: 'r1', fileId: 'f1', fileName: 'x.pdf' } })).status, 403, '이름 바꾸기');
  assert.equal((await call(editFile, e, member, { method: 'PUT', body: { id: 'r1', fileId: 'f1', folderId: 'd1' } })).status, 403, '옮기기');
});

test('화면: 항목 · 폴더 · 파일 관리 버튼은 canEdit, 교재 배포 · 검토 체크 · 배포 현황은 canWrite', () => {
  const src = readFileSync(new URL('../src/pages/portal/resource.astro', import.meta.url), 'utf8');
  assert.match(src, /\$\('addResourceBtn'\)\.hidden = !canEdit;/);
  assert.match(src, /\$\('editResourceBtn'\)\.hidden = !canEdit;/);
  assert.match(src, /\$\('matReportBtn'\)\.hidden = !canWrite;/);
  assert.match(src, /function openFileMenu\(tile, x, y\) \{\n\s*if \(!canEdit/);
  assert.match(src, /\.\.\.\(canWrite \? \[\[matIsPublished/);
  assert.match(src, /async function toggleMatPublish\(meta\) \{\n\s*if \(!canWrite/);
  assert.match(src, /async function setReviewConfirmation\(slug, confirmed\) \{\n\s*if \(!canWrite/);
});
