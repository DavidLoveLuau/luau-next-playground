<script lang="ts">
  let { label, left = false, width = $bindable(), height = $bindable() }: {
    label: string;
    left?: boolean;
    width?: string;
    height?: string;
  } = $props();

  let handle: HTMLButtonElement;
  let drag: { pointerId: number; vertical: boolean; start: number; size: number } | undefined;

  function panelSize(vertical: boolean) {
    const bounds = handle.parentElement!.getBoundingClientRect();
    return vertical ? bounds.height : bounds.width;
  }

  function resize(size: number, vertical: boolean) {
    const pixels = Math.max(vertical ? 80 : 180, Math.round(size)) + 'px';
    if (vertical) height = pixels;
    else width = pixels;
  }

  function startResize(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0) return;
    const vertical = matchMedia('(max-width: 767px)').matches;
    drag = {
      pointerId: event.pointerId,
      vertical,
      start: vertical ? event.clientY : event.clientX,
      size: panelSize(vertical),
    };
    handle.setPointerCapture(event.pointerId);
  }

  function moveResize(event: PointerEvent) {
    if (drag?.pointerId !== event.pointerId) return;
    const { vertical, start, size } = drag;
    resize(size + (left ? event.clientX - start : start - (vertical ? event.clientY : event.clientX)), vertical);
  }

  function resizeWithKeys(event: KeyboardEvent) {
    const vertical = matchMedia('(max-width: 767px)').matches;
    const [grow, shrink] = vertical ? ['ArrowUp', 'ArrowDown'] : left ? ['ArrowRight', 'ArrowLeft'] : ['ArrowLeft', 'ArrowRight'];
    if (event.key !== grow && event.key !== shrink) return;
    event.preventDefault();
    resize(panelSize(vertical) + (event.key === grow ? 24 : -24), vertical);
  }
</script>

<button
  type="button"
  class:left
  bind:this={handle}
  aria-label={label}
  onpointerdown={startResize}
  onpointermove={moveResize}
  onlostpointercapture={() => { drag = undefined; }}
  onkeydown={resizeWithKeys}
></button>

<style>
  button {
    position: absolute;
    z-index: 1;
    inset: 0 auto 0 -6px;
    width: 12px;
    cursor: col-resize;
    touch-action: none;
  }

  button.left { inset: 0 -6px 0 auto; }

  button::after {
    content: '';
    display: block;
    position: absolute;
    inset: 0 5px;
  }

  button:hover::after,
  button:active::after,
  button:focus-visible::after {
    background: var(--accent);
  }

  @media (max-width: 767px) {
    button {
      inset: -6px 0 auto;
      width: auto;
      height: 12px;
      cursor: row-resize;
    }

    button::after {
      inset: 5px 0;
    }
  }
</style>
