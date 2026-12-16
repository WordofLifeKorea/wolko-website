/**
 * 월코 소스북 큰 파일(원본 Word·PDF, 만든 책자 PDF) 보관 — 홈페이지의 NAS 통로(TEACH_NAS_URL/TOKEN, nas/camp-files)를 거쳐 NAS 에 둔다.
 * 책의 글은 D1(sourcebookBooks.js)에, 파일은 NAS 에 두고 책 본문의 files 목록에는 { key, kind, name, size, at, by } 만 적는다.
 * NAS 통로 설정이 없으면 시험·임시용 R2 바인딩 SOURCEBOOK_FILES 를 쓰고, 그것도 없으면 파일 올리기를 막는다(책 글은 그대로 저장된다).
 * NAS 통로 코드는 고치지 않고 부르기만 한다.
 */
import { nasStorageConfig, nasFileRequest } from './teachNasStorage.js';

export const MAX_FILE_BYTES = 95 * 1024 * 1024; // Workers 요청 본문 한도(100MB) 안쪽
export const FILE_KEY_RE = /^private-[a-f0-9-]{36}\.(docx|pdf|txt|md)$/; // private- 는 로그인 없이 받는 teach/file 길로는 열리지 않는다
export const FILE_KINDS = ['source', 'pdf'];
const TYPES = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8' };

export const extOf = (name) => (/\.([a-z0-9]{1,16})$/i.exec(String(name || '')) || [, ''])[1].toLowerCase();
export const isAllowedName = (name) => Object.hasOwn(TYPES, extOf(name));
export const disposition = (name) => `attachment; filename*=UTF-8''${encodeURIComponent(name)}`;

/** 보관소. 설정이 잘못됐으면 throw, 없으면 null */
export function fileStore(env) {
  const nas = nasStorageConfig(env);
  if (nas) {
    return {
      backend: 'nas',
      async put(key, body, { name, size }) {
        const res = await nasFileRequest(nas, key, { method: 'PUT', body, duplex: 'half',
          headers: { 'Content-Type': TYPES[extOf(key)] || 'application/octet-stream', 'Content-Length': String(size), 'Content-Disposition': disposition(name) } });
        if (res.status !== 201) throw new Error(`NAS ${res.status}`);
      },
      async get(key) {
        const res = await nasFileRequest(nas, key);
        if (res.status !== 200) return null;
        return { body: res.body, size: Number(res.headers.get('content-length')) || 0 };
      },
    };
  }
  const bucket = env.SOURCEBOOK_FILES;
  if (!bucket) return null;
  return {
    backend: 'r2',
    async put(key, body, { name }) { await bucket.put(`sourcebook/${key}`, body, { httpMetadata: { contentType: TYPES[extOf(key)] || 'application/octet-stream', contentDisposition: disposition(name) } }); },
    async get(key) { const o = await bucket.get(`sourcebook/${key}`); return o ? { body: o.body, size: o.size } : null; },
  };
}

export const newFileKey = (name) => `private-${crypto.randomUUID()}.${extOf(name)}`;
export const contentType = (key) => TYPES[extOf(key)] || 'application/octet-stream';
