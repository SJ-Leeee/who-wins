// 선수 목록: 프리셋 + 직접 만든 선수(이 브라우저의 localStorage)
import { cleanFace } from '../face/clean';
import { PRESETS } from './presets';
import type { Character } from './types';

const CUSTOM_KEY = 'whowins.characters.v1';

export function loadCustom(): Character[] {
  try {
    const list = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]');
    // 예전 형식(사진 텍스처)으로 저장된 얼굴은 특징값으로 바꿔 읽는다
    return Array.isArray(list) ? list.map((c) => ({ ...c, face: cleanFace(c.face) })) : [];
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

export function newId(): string {
  return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
