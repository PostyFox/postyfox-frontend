import { Component, computed, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { SequenceStep, SequenceStepAction } from '../../core/models/api.models';
import {
  ParentTarget,
  TargetOption,
  parentTag,
  restrictedLinkTags,
} from '../../core/models/sequence.util';

/** Edits one follow-up step (issue #36). Shared by the sequences page and the post status page. */
@Component({
  selector: 'app-sequence-step-editor',
  imports: [TranslocoDirective, FormsModule],
  templateUrl: './sequence-step-editor.component.html',
})
export class SequenceStepEditorComponent {
  readonly step = model.required<SequenceStep>();
  readonly options = input<TargetOption[]>([]);
  /** Known when adding to an existing post; null when editing a saved sequence. */
  readonly parentTargets = input<ParentTarget[] | null>(null);
  /** Makes element ids unique when several editors share a page. */
  readonly idPrefix = input('step');

  readonly actions = SequenceStepAction;
  readonly restricted = computed(() =>
    restrictedLinkTags(this.step(), this.options(), this.parentTargets()).join(', '),
  );
  readonly linkTags = computed(() => [
    ...new Set((this.parentTargets() ?? this.options()).map((t) => parentTag(t.platform))),
  ]);
  readonly tagsText = computed(() => this.step().tags.join(', '));
  /** `<input type="datetime-local">` wants local time with no zone/seconds. */
  readonly endAtLocal = computed(() => {
    const endAt = this.step().endAt;
    if (!endAt) return '';
    const local = new Date(endAt);
    local.setMinutes(local.getMinutes() - local.getTimezoneOffset());
    return local.toISOString().slice(0, 16);
  });

  patch(change: Partial<SequenceStep>): void {
    this.step.update((s) => ({ ...s, ...change }));
  }

  setBody(i: number, value: string): void {
    this.patch({ bodies: this.step().bodies.map((b, idx) => (idx === i ? value : b)) });
  }

  addBody(): void {
    this.patch({ bodies: [...this.step().bodies, ''] });
  }

  removeBody(i: number): void {
    this.patch({ bodies: this.step().bodies.filter((_, idx) => idx !== i) });
  }

  insertTag(i: number, tag: string): void {
    const body = this.step().bodies[i];
    this.setBody(i, body && !/\s$/.test(body) ? `${body} ${tag}` : body + tag);
  }

  setTags(text: string): void {
    this.patch({
      tags: text
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    });
  }

  toggleTarget(id: string): void {
    const targets = this.step().targets;
    this.patch({
      targets: targets.includes(id) ? targets.filter((t) => t !== id) : [...targets, id],
    });
  }

  setRepeat(on: boolean): void {
    this.patch(on ? { repeatHours: 24 } : { repeatHours: null, maxRuns: null, endAt: null });
  }

  setEndAt(value: string): void {
    this.patch({ endAt: value ? new Date(value).toISOString() : null });
  }
}
