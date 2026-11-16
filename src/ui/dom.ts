// 작은 DOM 도우미. 프레임워크 없이 화면을 만든다.
type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

/** h('button.primary', { onclick }, '시작') */
export function h<K extends keyof HTMLElementTagNameMap>(spec: K | `${K}.${string}`, props?: Props | Child, ...children: Child[]): HTMLElementTagNameMap[K] {
  const [tag, ...classes] = (spec as string).split('.');
  const el = document.createElement(tag) as HTMLElementTagNameMap[K];
  if (classes.length) el.className = classes.join(' ');
  const isProps = props && typeof props === 'object' && !(props instanceof Node);
  if (isProps) {
    for (const [k, v] of Object.entries(props as Props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
      else if (k in el) (el as any)[k] = v;
      else el.setAttribute(k, String(v));
    }
  } else if (props !== undefined) {
    children.unshift(props as Child);
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

export function toast(text: string, ms = 2600): void {
  const el = h('div.toast', text);
  document.body.append(el);
  setTimeout(() => el.remove(), ms);
}
