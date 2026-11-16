// 선수 목록: 프리셋 + 직접 만든 선수(이 브라우저의 localStorage). 얼굴 데이터도 같이 저장한다.
import { DEFAULT_FACE_OPTIONS, faceFromPhoto } from '../face/build';
import { PRESETS } from './presets';
import type { Character, FaceData } from './types';

const CUSTOM_KEY = 'whowins.characters.v1';
const FACE_CACHE_KEY = 'whowins.presetFaces.v3';

export function loadCustom(): Character[] {
  try {
    const list = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** 저장 실패(용량 초과 등)하면 false. 그래도 이번 화면에서는 계속 쓸 수 있다 */
export function saveCustom(character: Character): boolean {
  const list = loadCustom().filter((c) => c.id !== character.id);
  list.push(character);
  try {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export function deleteCustom(id: string): void {
  try {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(loadCustom().filter((c) => c.id !== id)));
  } catch {
    /* 저장소를 못 쓰면 화면 목록에서만 지운다 */
  }
}

export function allCharacters(): Character[] {
  return [...loadCustom(), ...PRESETS];
}

export function findCharacter(id: string): Character | undefined {
  return allCharacters().find((c) => c.id === id);
}

// ---------- 프리셋 얼굴: 처음 쓸 때 사진에서 만들고 캐시 ----------
const memory = new Map<string, Promise<FaceData | null>>();

function readCache(): Record<string, FaceData> {
  try {
    return JSON.parse(localStorage.getItem(FACE_CACHE_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

/** 얼굴이 준비된 선수를 돌려준다. 사진에서 얼굴을 못 찾으면 기본 얼굴(face: null) */
export async function ensureFace(c: Character): Promise<Character> {
  if (c.face || !c.photo) return c;
  let job = memory.get(c.id);
  if (!job) {
    job = (async () => {
      const cached = readCache()[c.id];
      if (cached) return cached;
      const face = await faceFromPhoto(import.meta.env.BASE_URL + c.photo!, { ...DEFAULT_FACE_OPTIONS, hairStyle: c.hair?.style ?? 'short', hairColor: c.hair?.color }).catch(() => null);
      if (face) {
        try {
          localStorage.setItem(FACE_CACHE_KEY, JSON.stringify({ ...readCache(), [c.id]: face }));
        } catch {
          /* 캐시는 없어도 된다 */
        }
      }
      return face;
    })();
    memory.set(c.id, job);
  }
  return { ...c, face: await job };
}

export function newId(): string {
  return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
