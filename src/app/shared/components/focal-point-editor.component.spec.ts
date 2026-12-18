import { TestBed } from '@angular/core/testing';
import { FocalPoint } from '../../core/models/api.models';
import { translocoTesting } from '../../../testing/transloco-testing';
import { FocalPointEditorComponent } from './focal-point-editor.component';

describe('FocalPointEditorComponent', () => {
  function render(point: FocalPoint | null) {
    TestBed.configureTestingModule({ imports: [FocalPointEditorComponent, translocoTesting()] });
    const fixture = TestBed.createComponent(FocalPointEditorComponent);
    fixture.componentRef.setInput('src', 'blob:img');
    fixture.componentRef.setInput('point', point);
    const emitted: FocalPoint[] = [];
    fixture.componentInstance.pointChange.subscribe((p) => emitted.push(p));
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    return {
      frame: root.querySelector('.focal-frame') as HTMLElement,
      marker: root.querySelector('.focal-marker') as HTMLElement,
      emitted,
    };
  }

  it('picks the spot that was clicked', () => {
    const { frame, emitted } = render(null);
    frame.setPointerCapture = () => undefined;
    frame.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 100 }) as DOMRect;

    frame.dispatchEvent(new MouseEvent('pointerdown', { clientX: 160, clientY: 45 }));

    expect(emitted).toEqual([{ x: 0.75, y: 0.25 }]);
  });

  it('nudges from the centre when nothing is chosen yet', () => {
    const { marker, emitted } = render(null);
    marker.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(emitted[0].x).toBeCloseTo(0.51);
    expect(emitted[0].y).toBe(0.5);
  });

  it('stays inside the image', () => {
    const { marker, emitted } = render({ x: 0, y: 1 });
    marker.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(emitted[0]).toEqual({ x: 0, y: 1 });
  });
});
