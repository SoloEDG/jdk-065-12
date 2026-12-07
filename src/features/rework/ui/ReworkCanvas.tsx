import { useEffect, useRef } from 'react';
import { drawRework, pickFocus, SIZE, type ReworkDrawModel } from '../lib/drawRework';
import type { FocusRef } from '../model/types';

export function ReworkCanvas({ model, onPick }: { model: ReworkDrawModel; onPick: (f: FocusRef) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (ctx) drawRework(ctx, model);
  }, [model]);
  return (
    <canvas
      ref={ref}
      width={SIZE}
      height={SIZE}
      className="rw-canvas"
      aria-label="返工分步预览：点击砖或新槽查看接缝"
      onPointerDown={e => {
        const box = e.currentTarget.getBoundingClientRect();
        const px = ((e.clientX - box.left) / box.width) * SIZE;
        const py = ((e.clientY - box.top) / box.height) * SIZE;
        const f = pickFocus(model.job, px, py, model.view);
        if (f) onPick(f);
      }}
    />
  );
}
