import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, translate } from '@jsverse/transloco';
import { forkJoin } from 'rxjs';
import { Sequence, SequenceStep } from '../../core/models/api.models';
import {
  TargetOption,
  isStepValid,
  newStep,
  normaliseStep,
  targetOptions,
} from '../../core/models/sequence.util';
import { ConfirmService } from '../../core/services/confirm.service';
import { ConnectorsService } from '../../core/services/connectors.service';
import { SequencesService } from '../../core/services/sequences.service';
import { ServicesService } from '../../core/services/services.service';
import { ToastService } from '../../core/services/toast.service';
import { EmptyStateComponent } from '../../shared/components/empty-state.component';
import { PageHeaderComponent } from '../../shared/components/page-header.component';
import { SequenceStepEditorComponent } from '../../shared/components/sequence-step-editor.component';

interface EditModel {
  id: string | null;
  name: string;
  steps: SequenceStep[];
}

/** Reusable follow-up sequences (issue #36). */
@Component({
  selector: 'app-sequences',
  imports: [
    TranslocoDirective,
    FormsModule,
    PageHeaderComponent,
    EmptyStateComponent,
    SequenceStepEditorComponent,
  ],
  templateUrl: './sequences.component.html',
})
export class SequencesComponent {
  private sequences = inject(SequencesService);
  private connectors = inject(ConnectorsService);
  private services = inject(ServicesService);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);

  readonly list = signal<Sequence[]>([]);
  readonly options = signal<TargetOption[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly edit = signal<EditModel | null>(null);
  readonly canSave = computed(() => {
    const e = this.edit();
    return !!e && !!e.name.trim() && e.steps.every(isStepValid);
  });

  constructor() {
    forkJoin({
      connectors: this.connectors.list(),
      destinations: this.connectors.listAllDestinations(),
      catalogue: this.services.list(),
    }).subscribe({
      next: (r) => this.options.set(targetOptions(r.connectors, r.destinations, r.catalogue)),
      error: () => this.toast.error(translate('sequences.couldNotLoadTargets')),
    });
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.sequences.list().subscribe({
      next: (s) => {
        this.list.set(s);
        this.loading.set(false);
      },
      error: () => {
        this.toast.error(translate('sequences.couldNotLoad'));
        this.loading.set(false);
      },
    });
  }

  newSequence(): void {
    this.edit.set({ id: null, name: '', steps: [newStep()] });
  }

  openEdit(s: Sequence): void {
    this.edit.set({ ...s, steps: s.steps.map(normaliseStep) });
  }

  close(): void {
    this.edit.set(null);
  }

  setName(name: string): void {
    this.edit.update((e) => e && { ...e, name });
  }

  setStep(i: number, step: SequenceStep): void {
    this.edit.update((e) => e && { ...e, steps: e.steps.map((s, idx) => (idx === i ? step : s)) });
  }

  addStep(): void {
    this.edit.update((e) => e && { ...e, steps: [...e.steps, newStep()] });
  }

  removeStep(i: number): void {
    this.edit.update((e) => e && { ...e, steps: e.steps.filter((_, idx) => idx !== i) });
  }

  save(): void {
    const e = this.edit();
    if (!e || !this.canSave()) return;
    this.saving.set(true);
    this.sequences.upsert({ id: e.id, name: e.name.trim(), steps: e.steps }).subscribe({
      next: () => {
        this.toast.success(translate('sequences.saved'));
        this.saving.set(false);
        this.close();
        this.load();
      },
      error: (err) => {
        this.toast.error(translate('sequences.couldNotSave'), err?.error?.error);
        this.saving.set(false);
      },
    });
  }

  async remove(s: Sequence): Promise<void> {
    const ok = await this.confirm.ask({
      title: translate('sequences.deleteSequence'),
      message: translate('sequences.deleteMessage', { name: s.name }),
      confirmText: translate('sequences.delete'),
      kind: 'danger',
    });
    if (!ok) return;
    this.sequences.delete(s.id).subscribe({
      next: () => {
        this.toast.success(translate('sequences.deleted'));
        this.load();
      },
      error: () => this.toast.error(translate('sequences.couldNotDelete')),
    });
  }
}
