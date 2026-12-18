import { Component, ElementRef, computed, input, output, viewChild } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { FocalPoint } from '../../core/models/api.models';

/** Fraction of the image an arrow key moves the point by. */
const KEY_STEP = 0.01;
const CENTRE: FocalPoint = { x: 0.5, y: 0.5 };
const clamp = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Lets the author pick the spot that should stay visible when a platform crops previews. Click or
 * drag anywhere on the image, or nudge the marker with the arrow keys. With no point chosen the
 * marker sits faded at the centre, which is where platforms crop by default.
 */
@Component({
  selector: 'app-focal-point-editor',
  imports: [TranslocoPipe],
  template: `
    <div
      #frame
      class="focal-frame position-relative d-inline-block overflow-hidden rounded"
      (pointerdown)="begin($event)"
    >
      <img
        [src]="src()"
        [alt]="'compose.focalImageAlt' | transloco"
        class="d-block"
        draggable="false"
      />
      <div
        class="focal-marker position-absolute rounded-circle"
        [class.opacity-50]="!point()"
        tabindex="0"
        role="slider"
        [attr.aria-label]="'compose.focalMarkerLabel' | transloco"
        [attr.aria-valuetext]="valueText()"
        [style.left.%]="shown().x * 100"
        [style.top.%]="shown().y * 100"
        (keydown)="onKey($event)"
      ></div>
    </div>
  `,
  styles: `
    .focal-frame {
      max-width: 100%;
      cursor: crosshair;
      touch-action: none;
      user-select: none;
    }
    .focal-frame img {
      max-width: 100%;
      max-height: 60vh;
    }
    .focal-marker {
      width: 28px;
      height: 28px;
      transform: translate(-50%, -50%);
      border: 3px solid #fff;
      box-shadow:
        0 0 0 2px rgba(0, 0, 0, 0.7),
        inset 0 0 0 2px rgba(0, 0, 0, 0.7);
    }
    .focal-marker:focus-visible {
      outline: 3px solid var(--bs-primary);
      outline-offset: 2px;
    }
  `,
})
export class FocalPointEditorComponent {
  readonly src = input.required<string>();
  readonly point = input<FocalPoint | null>(null);
  readonly pointChange = output<FocalPoint>();

  readonly shown = computed(() => this.point() ?? CENTRE);

  private readonly frame = viewChild.required<ElementRef<HTMLElement>>('frame');

  valueText(): string {
    const p = this.shown();
    return `${Math.round(p.x * 100)}%, ${Math.round(p.y * 100)}%`;
  }

  begin(event: PointerEvent): void {
    event.preventDefault();
    const target = this.frame().nativeElement;
    target.setPointerCapture(event.pointerId);
    const bounds = target.getBoundingClientRect();
    const pick = (e: PointerEvent) =>
      this.emit((e.clientX - bounds.left) / bounds.width, (e.clientY - bounds.top) / bounds.height);
    const onUp = () => {
      target.removeEventListener('pointermove', pick);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
    };
    target.addEventListener('pointermove', pick);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
    pick(event);
  }

  onKey(event: KeyboardEvent): void {
    const steps: Record<string, [number, number]> = {
      ArrowLeft: [-KEY_STEP, 0],
      ArrowRight: [KEY_STEP, 0],
      ArrowUp: [0, -KEY_STEP],
      ArrowDown: [0, KEY_STEP],
    };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    const p = this.shown();
    this.emit(p.x + step[0], p.y + step[1]);
  }

  private emit(x: number, y: number): void {
    this.pointChange.emit({ x: clamp(x), y: clamp(y) });
  }
}
