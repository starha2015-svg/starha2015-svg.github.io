/* RAW(캐논 .CR2) 지원 — 파일 전체를 브라우저 안에서만 읽는다.
   CR2는 TIFF 구조(IFD0·SubIFD(0x014a)·IFD1 등) 안에 JPEG를 여러 개 품고 있다.
   160×120 썸네일이 아니라 가장 큰(=해상도가 가장 높은) 내장 JPEG를 꺼내 image/jpeg Blob으로 돌려준다.
   IFD 해석이 안 되는 변형 파일은 바이너리 전체에서 FF D8 FF … FF D9 후보를 훑는 폴백으로 처리한다. */

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
const TAG_STRIP_OFFSETS = 0x0111;
const TAG_STRIP_COUNTS = 0x0117;
const TAG_JPEG_OFFSET = 0x0201;
const TAG_JPEG_LENGTH = 0x0202;
const TAG_SUB_IFDS = 0x014a;
const TAG_EXIF_IFD = 0x8769;
const TAG_GPS_IFD = 0x8825;

export function isRawFile(file) {
  if (!file) return false;
  const name = file.name || '';
  if (/\.cr2$/i.test(name)) return true;
  const type = (file.type || '').toLowerCase();
  return type === 'image/x-canon-cr2' || type === 'image/x-cr2' || type.includes('canon-cr2');
}

/* TIFF 헤더("II*\0" / "MM\0*")가 시작하는 위치. 보통 0이지만 앞에 뭔가 붙은 파일도 대비. */
function findTiffBase(bytes) {
  if (bytes.length < 8) return -1;
  const le = bytes[0] === 0x49 && bytes[1] === 0x49;
  const be = bytes[0] === 0x4d && bytes[1] === 0x4d;
  if (le && bytes[2] === 0x2a && bytes[3] === 0x00) return 0;
  if (be && bytes[2] === 0x00 && bytes[3] === 0x2a) return 0;
  const lim = Math.min(bytes.length - 4, 65536);
  for (let i = 1; i < lim; i++) {
    if (bytes[i] === 0x49 && bytes[i + 1] === 0x49 && bytes[i + 2] === 0x2a && bytes[i + 3] === 0x00) return i;
    if (bytes[i] === 0x4d && bytes[i + 1] === 0x4d && bytes[i + 2] === 0x00 && bytes[i + 3] === 0x2a) return i;
  }
  return -1;
}

/* TIFF 태그 값(배열) 읽기. entry는 IFD 안 엔트리의 절대 위치. */
function readEntryValues(dv, bytes, base, entry, little) {
  const type = dv.getUint16(entry + 2, little);
  const count = dv.getUint32(entry + 4, little);
  const size = TYPE_SIZE[type];
  if (!size || count === 0 || count > 200000) return null;
  const total = size * count;
  let pos;
  if (total <= 4) {
    pos = entry + 8;
  } else {
    pos = base + dv.getUint32(entry + 8, little);
  }
  if (pos < 0 || pos + total > bytes.length) return null;
  const out = [];
  for (let i = 0; i < count; i++) {
    const p = pos + i * size;
    let v;
    switch (type) {
      case 1: case 2: case 7: v = bytes[p]; break;
      case 3: v = dv.getUint16(p, little); break;
      case 4: case 9: v = dv.getUint32(p, little); break;
      case 5: case 10: v = dv.getUint32(p, little); break;
      case 6: v = dv.getInt8(p); break;
      case 8: v = dv.getInt16(p, little); break;
      case 11: v = dv.getFloat32(p, little); break;
      case 12: v = dv.getFloat64(p, little); break;
      default: v = 0;
    }
    out.push(v);
  }
  return out;
}

/* IFD 트리를 따라가며 JPEG 후보(offset/length)를 모은다. */
export function collectTiffJpegCandidates(bytes, base) {
  const little = bytes[base] === 0x49;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = o => dv.getUint16(o, little);
  const u32 = o => dv.getUint32(o, little);
  const found = [];
  const seen = new Set();
  const queue = [];

  const first = u32(base + 4);
  if (first > 0 && base + first < bytes.length) queue.push(first);

  const parseIfd = ifd => {
    const abs = base + ifd;
    if (abs < 0 || abs + 2 > bytes.length || seen.has(abs)) return;
    seen.add(abs);
    const n = u16(abs);
    if (n > 512) return;
    const stripOffsets = [];
    const stripCounts = [];
    let jpegOff = null;
    let jpegLen = 0;
    const subs = [];
    for (let i = 0; i < n; i++) {
      const e = abs + 2 + i * 12;
      if (e + 12 > bytes.length) break;
      const tag = u16(e);
      if (tag === TAG_STRIP_OFFSETS) {
        const v = readEntryValues(dv, bytes, base, e, little);
        if (v) stripOffsets.push(...v);
      } else if (tag === TAG_STRIP_COUNTS) {
        const v = readEntryValues(dv, bytes, base, e, little);
        if (v) stripCounts.push(...v);
      } else if (tag === TAG_JPEG_OFFSET) {
        const v = readEntryValues(dv, bytes, base, e, little);
        if (v && v.length) jpegOff = v[0];
      } else if (tag === TAG_JPEG_LENGTH) {
        const v = readEntryValues(dv, bytes, base, e, little);
        if (v && v.length) jpegLen = v[0];
      } else if (tag === TAG_SUB_IFDS || tag === TAG_EXIF_IFD || tag === TAG_GPS_IFD) {
        const v = readEntryValues(dv, bytes, base, e, little);
        if (v) subs.push(...v);
      }
    }
    for (let i = 0; i < stripOffsets.length; i++) {
      found.push({ offset: base + stripOffsets[i], length: stripCounts[i] || 0 });
    }
    if (jpegOff) found.push({ offset: base + jpegOff, length: jpegLen || 0 });
    for (const s of subs) if (s > 0 && base + s < bytes.length) queue.push(s);
    const next = u32(abs + 2 + n * 12);
    if (next > 0 && base + next < bytes.length) queue.push(next);
  };

  let guard = 0;
  while (queue.length && guard++ < 64) parseIfd(queue.shift());
  return found;
}

/* JPEG SOF 마커에서 해상도만 읽는다(전체 디코딩 없이 후보 크기 비교용). */
export function jpegSize(bytes, off) {
  if (off < 0 || off + 4 > bytes.length) return null;
  if (bytes[off] !== 0xff || bytes[off + 1] !== 0xd8) return null;
  let p = off + 2;
  const end = Math.min(bytes.length, off + 4100000);
  while (p + 3 < end) {
    if (bytes[p] !== 0xff) { p++; continue; }
    const marker = bytes[p + 1];
    if (marker === 0xff) { p++; continue; }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { p += 2; continue; }
    if (marker === 0xd9 || marker === 0xda) return null;
    const len = (bytes[p + 2] << 8) | bytes[p + 3];
    if (len < 2) return null;
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      if (p + 9 > end) return null;
      const h = (bytes[p + 5] << 8) | bytes[p + 6];
      const w = (bytes[p + 7] << 8) | bytes[p + 8];
      if (!w || !h) return null;
      return { width: w, height: h };
    }
    p += 2 + len;
  }
  return null;
}

/* JPEG 는 0xFF 0xD9(EOI)로 끝난다. 길이 정보가 없는 CR2 태그를 위해 끝 후보를 몇 개 찾아 둔다. */
function jpegEnds(bytes, off, want) {
  const ends = [];
  for (let p = off + 4; p + 1 < bytes.length && ends.length < want; p++) {
    if (bytes[p] === 0xff && bytes[p + 1] === 0xd9) ends.push(p + 2);
  }
  return ends;
}

async function canDecode(blob) {
  if (typeof createImageBitmap !== 'function') return true;
  try {
    const bmp = await createImageBitmap(blob);
    const ok = (bmp.width || 0) > 0 && (bmp.height || 0) > 0;
    if (bmp.close) bmp.close();
    return ok;
  } catch (e) {
    return false;
  }
}

/* 바이너리 전체에서 JPEG 후보를 훑는 폴백. */
function scanForJpegs(bytes) {
  const hits = [];
  for (let i = 0; i + 3 < bytes.length; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) {
      const dim = jpegSize(bytes, i);
      if (dim && dim.width >= 320 && dim.height >= 200) {
        hits.push({ offset: i, width: dim.width, height: dim.height, area: dim.width * dim.height });
      }
      i += 2;
    }
  }
  hits.sort((a, b) => b.area - a.area);
  return hits;
}
/**
 * RAW 파일에서 가장 큰 내장 JPEG를 꺼낸다.
 * @returns {Promise<{blob: Blob, width: number, height: number, method: string, bytes: number}>}
 */
export async function extractRawJpeg(file) {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const size = bytes.length;

  const base = findTiffBase(bytes);
  const candidates = [];
  if (base >= 0) {
    try {
      const raw = collectTiffJpegCandidates(bytes, base);
      for (const c of raw) {
        const off = c.offset | 0;
        if (off < 0 || off + 4 > size) continue;
        const dim = jpegSize(bytes, off);
        if (!dim) continue;
        let ends;
        if (c.length > 0) {
          const len = Math.min(c.length | 0, size - off);
          if (len < 1024) continue;
          ends = [off + len];
        } else {
          // 길이 태그가 없는 파일: EOI 를 찾아 끝을 정한다.
          ends = jpegEnds(bytes, off, 3);
          if (!ends.length) ends = [size];
        }
        candidates.push({ offset: off, ends, area: dim.width * dim.height, width: dim.width, height: dim.height, method: 'ifd' });
      }
    } catch (e) { /* IFD 해석 실패 → 폴백으로 */ }
  }
  candidates.sort((a, b) => b.area - a.area || b.ends[0] - a.ends[0]);

  for (const c of candidates.slice(0, 8)) {
    for (const end of c.ends) {
      if (end - c.offset < 1024) continue;
      const blob = new Blob([bytes.subarray(c.offset, end)], { type: 'image/jpeg' });
      if (await canDecode(blob)) {
        return { blob, width: c.width, height: c.height, method: c.method, bytes: end - c.offset };
      }
    }
  }

  // 폴백: 바이너리 안의 FF D8 FF … FF D9 후보 중 실제로 디코딩되는 가장 큰 이미지
  const hits = scanForJpegs(bytes);
  for (const h of hits.slice(0, 4)) {
    const ends = jpegEnds(bytes, h.offset, 3);
    for (const end of ends) {
      if (end - h.offset < 1024) continue;
      const blob = new Blob([bytes.subarray(h.offset, end)], { type: 'image/jpeg' });
      if (await canDecode(blob)) {
        return { blob, width: h.width, height: h.height, method: 'scan', bytes: end - h.offset };
      }
    }
  }

  throw new Error('CR2 안에서 열 수 있는 JPEG를 찾지 못했습니다.');
}
