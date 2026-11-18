// 화풍: 몇 단계로 끊어지는 그림자(툰 셰이딩)와 검은 외곽선
import * as THREE from 'three';

let gradient: THREE.DataTexture | null = null;
/**
 * 그림자 단계. 빛과 면의 각도(-1~1)를 네 칸으로 나눈다: 등진 면 둘은 0 (그 조명을 받지 않음), 비스듬한 면 · 정면.
 * 등진 면에 값을 주면 뒤쪽 테두리 조명까지 모든 면을 밝혀 경기장에서 몸이 하얗게 번진다
 */
export function toonGradient(): THREE.DataTexture {
  if (!gradient) {
    gradient = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255, 0, 0, 0, 255, 150, 150, 150, 255, 255, 255, 255, 255]), 4, 1, THREE.RGBAFormat);
    gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
    gradient.generateMipmaps = false;
    gradient.needsUpdate = true;
  }
  return gradient;
}

/**
 * 외곽선 재질: 면을 법선 방향으로 thickness 만큼 부풀린 뒤 뒷면만 검게 그린다.
 * 뼈대로 움직이는 메시에도 그대로 쓸 수 있다 (부풀린 뒤에 뼈 변형이 적용된다)
 */
export function outlineMaterial(thickness: number, color = 0x141414): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uOutline = { value: thickness };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float uOutline;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed += normalize(normal) * uOutline;');
  };
  return mat;
}
