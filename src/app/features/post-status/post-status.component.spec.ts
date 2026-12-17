import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import {
  AutomationAction,
  AutomationStatus,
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

describe('PostStatusComponent title and reposts', () => {
  function statusOf(rootStatus: PostRootStatus): PostStatus {
    return {
      postId: 'p1',
      rootStatus,
      title: 'Old',
      followUps: [],
      targets: [
        {
          targetId: 't1',
          platform: 'Mastodon',
          status: 0,
          attempts: 1,
          automations: [
            {
              id: 'a1',
              action: AutomationAction.Repost,
              delayHours: 0.25,
              dueAt: '2026-12-06T10:15:00Z',
              status: AutomationStatus.Pending,
              error: null,
              executedAt: null,
              byConnectorId: 'conn-a',
            },
          ],
        },
      ],
    } as unknown as PostStatus;
  }
  let posts: { getStatus: ReturnType<typeof vi.fn>; rename: ReturnType<typeof vi.fn> };

  async function create(rootStatus: PostRootStatus) {
    vi.useFakeTimers();
    posts = {
      getStatus: vi.fn(() => of(statusOf(rootStatus))),
      rename: vi.fn(() => of(undefined)),
    };
    await TestBed.configureTestingModule({
      imports: [PostStatusComponent, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: PostsService, useValue: posts },
        { provide: SequencesService, useValue: { list: () => of([]) } },
        {
          provide: ConnectorsService,
          useValue: {
            list: () => of([{ id: 'conn-a', displayName: 'Alt account' }]),
            listAllDestinations: () => of([]),
          },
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

  it('renames a finished post and says posted content is unchanged', async () => {
    const fixture = await create(PostRootStatus.Delivered);
    const el: HTMLElement = fixture.nativeElement;
    el.querySelector<HTMLButtonElement>('button[aria-label="Edit title"]')!.click();
    fixture.detectChanges();
    expect(el.textContent).toContain('Anything already posted stays as it is.');

    fixture.componentInstance.editingTitle.set('  What it was about ');
    fixture.componentInstance.saveTitle();
    fixture.detectChanges();

    expect(posts.rename).toHaveBeenCalledWith('p1', 'What it was about');
    expect(fixture.componentInstance.status()?.title).toBe('What it was about');
    expect(fixture.componentInstance.editingTitle()).toBeNull();
  });

  it('offers no title edit while the post is still going out', async () => {
    const fixture = await create(PostRootStatus.Delivering);
    const el: HTMLElement = fixture.nativeElement;
    expect(el.textContent).toContain('Old');
    expect(el.querySelector('button[aria-label="Edit title"]')).toBeNull();
  });

  it('names the account a repost comes from, with its delay in minutes', async () => {
    const fixture = await create(PostRootStatus.Delivered);
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('by Alt account');
    expect(text).toContain('in 15 min');
  });
});

describe('PostStatusComponent comments', () => {
  const target = {
    targetId: 't1',
    status: 'Delivered',
    externalId: 'e1',
    externalUrl: 'https://x/1',
    error: null,
    attempts: 1,
    includeTags: true,
    tagsOmitted: 0,
    rating: null,
    automations: [],
  };
  const status = {
    postId: 'p1',
    rootStatus: PostRootStatus.Delivered,
    followUps: [],
    targets: [
      {
        ...target,
        platform: 'Mastodon',
        commentsNextPollAt: '2026-12-17T12:15:00Z',
        comments: [
          {
            id: 'c1',
            authorName: 'Bob',
            authorUrl: 'https://x/@bob',
            text: 'Lovely\ncolours',
            url: 'https://x/@bob/9',
            postedAt: '2026-12-17T10:00:00Z',
          },
        ],
      },
      {
        ...target,
        targetId: 't2',
        platform: 'Bluesky',
        commentsError: 'HTTP 403 insufficient scope',
      },
      { ...target, targetId: 't3', platform: 'Discord' },
    ],
  } as unknown as PostStatus;

  async function create() {
    vi.useFakeTimers();
    await TestBed.configureTestingModule({
      imports: [PostStatusComponent, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: PostsService, useValue: { getStatus: () => of(status) } },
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

  it('shows comments and check state only for watched targets', async () => {
    const fixture = await create();
    const c = fixture.componentInstance;
    const el: HTMLElement = fixture.nativeElement;

    expect(c.commentTargets().map((t) => t.platform)).toEqual(['Mastodon', 'Bluesky']);
    expect(c.commentCount()).toBe(1);
    expect(el.textContent).toContain('Comments (1)');
    expect(el.textContent).toContain('Lovely\ncolours');
    expect(el.querySelector('a[href="https://x/@bob"]')?.textContent).toContain('Bob');
    expect(el.querySelector('a[href="https://x/@bob/9"]')).not.toBeNull();
    expect(el.textContent).toContain("Couldn't check for comments: HTTP 403 insufficient scope");
    expect(el.textContent).toContain('No comments yet');
  });
});
