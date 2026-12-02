import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import {
  FollowUpStatus,
  PostRootStatus,
  PostStatus,
  SequenceStepAction,
} from '../../core/models/api.models';
import { ConnectorsService } from '../../core/services/connectors.service';
import { PostsService } from '../../core/services/posts.service';
import { SequencesService } from '../../core/services/sequences.service';
import { ServicesService } from '../../core/services/services.service';
import { translocoTesting } from '../../../testing/transloco-testing';
import { PostStatusComponent } from './post-status.component';

describe('PostStatusComponent follow-ups', () => {
  const status = {
    postId: 'p1',
    rootStatus: PostRootStatus.Delivered,
    targets: [],
    followUps: [
      {
        id: 'f1',
        step: { action: SequenceStepAction.Post, bodies: ['Last chance'], repeatHours: 24 },
        status: FollowUpStatus.Active,
        nextRunAt: '2026-12-03T10:00:00Z',
        runCount: 2,
        lastPostId: 'p2',
        error: null,
      },
    ],
  } as unknown as PostStatus;
  const posts = {
    getStatus: vi.fn(() => of(status)),
    addFollowUps: vi.fn(() => of(undefined)),
    stopFollowUp: vi.fn(() => of(undefined)),
  };

  async function create() {
    vi.useFakeTimers();
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [PostStatusComponent, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: PostsService, useValue: posts },
        { provide: SequencesService, useValue: { list: () => of([]) } },
        {
          provide: ConnectorsService,
          useValue: { list: () => of([]), listAllDestinations: () => of([]) },
        },
        { provide: ServicesService, useValue: { list: () => of([]) } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PostStatusComponent);
    fixture.componentRef.setInput('id', 'p1');
    fixture.detectChanges();
    vi.advanceTimersByTime(1);
    fixture.detectChanges();
    return fixture;
  }

  afterEach(() => vi.useRealTimers());

  it('lists and stops follow-ups', async () => {
    const fixture = await create();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.textContent).toContain('Last chance');
    expect(el.textContent).toContain('Every 24 hours');

    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Stop')!.click();
    expect(posts.stopFollowUp).toHaveBeenCalledWith('p1', 'f1');
  });

  it('adds a quick follow-up once it has text', async () => {
    const c = (await create()).componentInstance;
    c.openFollowUp();
    c.saveFollowUp();
    expect(posts.addFollowUps).not.toHaveBeenCalled();

    c.adding.update((s) => s && { ...s, bodies: ['Hi'] });
    c.saveFollowUp();
    expect(posts.addFollowUps).toHaveBeenCalledWith('p1', {
      step: expect.objectContaining({ bodies: ['Hi'] }),
    });
    expect(c.adding()).toBeNull();
  });

  it('loads the other post when the route id changes', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('id', 'p2');
    vi.advanceTimersByTime(1);
    expect(posts.getStatus).toHaveBeenLastCalledWith('p2');
  });
});
