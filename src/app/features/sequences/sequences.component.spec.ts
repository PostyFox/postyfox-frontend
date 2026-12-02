import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { Sequence, SequenceStepAction } from '../../core/models/api.models';
import { ConnectorsService } from '../../core/services/connectors.service';
import { SequencesService } from '../../core/services/sequences.service';
import { ServicesService } from '../../core/services/services.service';
import { SequencesComponent } from './sequences.component';
import { translocoTesting } from '../../../testing/transloco-testing';

describe('SequencesComponent', () => {
  // As returned for a step created through the API without its optional fields.
  const saved = {
    id: 's1',
    name: 'Competition',
    steps: [
      { action: SequenceStepAction.Repost, delayHours: 1, bodies: null, tags: null, targets: null },
    ],
  } as unknown as Sequence;
  const sequences = { list: vi.fn(() => of([saved])), upsert: vi.fn(() => of(saved)) };

  beforeEach(async () => {
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [SequencesComponent, translocoTesting()],
      providers: [
        { provide: SequencesService, useValue: sequences },
        {
          provide: ConnectorsService,
          useValue: {
            list: () => of([{ id: 'c1', platform: 'BlueSky', displayName: 'Sky', enabled: true }]),
            listAllDestinations: () => of([]),
          },
        },
        { provide: ServicesService, useValue: { list: () => of([]) } },
      ],
    }).compileComponents();
  });

  it('writes a step through the editor and saves it', () => {
    const fixture = TestBed.createComponent(SequencesComponent);
    const c = fixture.componentInstance;
    c.newSequence();
    c.setName(' Promo ');
    fixture.detectChanges();
    expect(c.canSave()).toBe(false);

    const el: HTMLElement = fixture.nativeElement;
    const tag = [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === '{parent_post_bluesky}',
    )!;
    tag.click();
    fixture.detectChanges();
    c.save();

    expect(sequences.upsert).toHaveBeenCalledWith({
      id: null,
      name: 'Promo',
      steps: [expect.objectContaining({ bodies: ['{parent_post_bluesky}'], delayHours: 24 })],
    });
  });

  it('opens a step saved without its optional fields', () => {
    const fixture = TestBed.createComponent(SequencesComponent);
    fixture.componentInstance.openEdit(saved);
    fixture.detectChanges();
    expect(fixture.componentInstance.canSave()).toBe(true);
  });
});
