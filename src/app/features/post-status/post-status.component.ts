import { DatePipe, ViewportScroller } from '@angular/common';
import {
  Component,
  Injector,
  Input,
  OnDestroy,
  OnInit,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, translate } from '@jsverse/transloco';
import { Subscription, forkJoin, switchMap, timer } from 'rxjs';
import {
  AutomationAction,
  AutomationStatus,
  ContentRating,
  FollowUpStatus,
  PostFollowUp,
  PostRootStatus,
  PostStatus,
  PostTargetAutomation,
  PostTargetStatus,
  Sequence,
  SequenceStep,
  SequenceStepAction,
} from '../../core/models/api.models';
import { TargetOption, isStepValid, newStep, targetOptions } from '../../core/models/sequence.util';
import { contentRatingOptions } from '../../core/models/platforms';
import {
  ROOT_STATUS_META,
  TARGET_STATUS_META,
  isRootStatusPending,
} from '../../core/models/status.util';
import { ConnectorsService } from '../../core/services/connectors.service';
import { PostsService } from '../../core/services/posts.service';
import { SequencesService } from '../../core/services/sequences.service';
import { ServicesService } from '../../core/services/services.service';
import { ToastService } from '../../core/services/toast.service';
import { PageHeaderComponent } from '../../shared/components/page-header.component';
import { SequenceStepEditorComponent } from '../../shared/components/sequence-step-editor.component';
import { StatusBadgeComponent } from '../../shared/components/status-badge.component';

@Component({
  selector: 'app-post-status',
  imports: [
    TranslocoDirective,
    FormsModule,
    DatePipe,
    RouterLink,
    PageHeaderComponent,
    StatusBadgeComponent,
    SequenceStepEditorComponent,
  ],
  templateUrl: './post-status.component.html',
})
export class PostStatusComponent implements OnInit, OnDestroy {
  /** Bound from the `:id` route param (withComponentInputBinding). */
  @Input() set id(value: string) {
    // Parent/child links swap the id without recreating the component.
    const changed = this.postId !== '' && this.postId !== value;
    this.postId = value;
    if (changed) {
      this.stop();
      this.status.set(null);
      this.loading.set(true);
      this.notFound.set(false);
      this.adding.set(null);
      this.start();
    }
  }
  private postId = '';

  private posts = inject(PostsService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private scroller = inject(ViewportScroller);
  private injector = inject(Injector);
  private toast = inject(ToastService);
  private sequences = inject(SequencesService);
  private connectors = inject(ConnectorsService);
  private services = inject(ServicesService);
  private sub?: Subscription;

  readonly status = signal<PostStatus | null>(null);
  readonly loading = signal(true);
  readonly polling = signal(false);
  readonly notFound = signal(false);
  /** Automation ids with a cancel in flight, so their button disables/spins. */
  readonly cancellingAutomation = signal<Set<string>>(new Set());
  /** Loading this post's content to open it in the composer. */
  readonly openingEditor = signal(false);
  /** The title being edited, or null when not editing. */
  readonly editingTitle = signal<string | null>(null);
  readonly savingTitle = signal(false);
  /** Display names of the user's connectors, for reposts from another account. */
  readonly connectorNames = signal<Record<string, string>>({});
  readonly automationStatus = AutomationStatus;

  readonly followUpStatus = FollowUpStatus;
  readonly stepAction = SequenceStepAction;
  /** The quick follow-up being written, or null when the form is closed. */
  readonly adding = signal<SequenceStep | null>(null);
  readonly savingFollowUp = signal(false);
  readonly sequenceList = signal<Sequence[]>([]);
  readonly sequenceId = signal('');
  readonly targetOptions = signal<TargetOption[]>([]);
  readonly canAddFollowUp = computed(() => {
    const root = this.status()?.rootStatus;
    return (
      root !== undefined &&
      ![PostRootStatus.Draft, PostRootStatus.Failed, PostRootStatus.Cancelled].includes(root)
    );
  });
  readonly canSaveFollowUp = computed(() => {
    const step = this.adding();
    return !this.savingFollowUp() && (!!this.sequenceId() || (!!step && isStepValid(step)));
  });

  /** Only a finished post: before then the title can still change what gets posted. */
  readonly canEditTitle = computed(() => {
    const root = this.status()?.rootStatus;
    return (
      root !== undefined &&
      [
        PostRootStatus.Delivered,
        PostRootStatus.PartiallyFailed,
        PostRootStatus.Failed,
        PostRootStatus.Cancelled,
      ].includes(root)
    );
  });

  /** Targets with comments, a comment check pending, or a failed check, for the comments card. */
  readonly commentTargets = computed(() =>
    (this.status()?.targets ?? []).filter(
      (t) => t.comments?.length || t.commentsNextPollAt || t.commentsError,
    ),
  );
  readonly commentCount = computed(() =>
    this.commentTargets().reduce((n, t) => n + (t.comments?.length ?? 0), 0),
  );

  readonly rootMeta = computed(() => {
    const s = this.status();
    return s ? ROOT_STATUS_META[s.rootStatus] : null;
  });

  targetMeta(t: PostTargetStatus) {
    return TARGET_STATUS_META[t.status];
  }

  ratingLabel(rating: ContentRating | null): string | null {
    const key = contentRatingOptions.find((o) => o.value === rating)?.label;
    return key ? translate(key) : null;
  }

  automationActionLabel(action: AutomationAction): string {
    return action === AutomationAction.Repost
      ? translate('postStatus.repost')
      : translate('postStatus.delete');
  }

  /** The delay of a repost from another account, which is set in minutes. */
  minutes(delayHours: number): number {
    return Math.round(delayHours * 60);
  }

  saveTitle(): void {
    const title = this.editingTitle();
    if (title === null || this.savingTitle()) return;
    this.savingTitle.set(true);
    this.posts.rename(this.postId, title.trim()).subscribe({
      next: () => {
        this.status.update((s) => (s ? { ...s, title: title.trim() } : s));
        this.editingTitle.set(null);
        this.savingTitle.set(false);
        this.toast.success(translate('postStatus.titleSaved'));
      },
      error: (err) => {
        this.savingTitle.set(false);
        this.toast.error(translate('postStatus.couldNotSaveTitle'), err?.error?.error);
      },
    });
  }

  isCancellingAutomation(id: string): boolean {
    return this.cancellingAutomation().has(id);
  }

  /** Cancels a not-yet-executed automation rule (issue #323). */
  cancelAutomation(postId: string, automation: PostTargetAutomation): void {
    this.cancellingAutomation.update((s) => new Set(s).add(automation.id));
    this.posts.cancelAutomation(postId, automation.id).subscribe({
      next: () => {
        this.toast.success(translate('postStatus.automationCancelled'));
        this.refreshOnce();
      },
      error: (err) => {
        this.cancellingAutomation.update((s) => {
          const next = new Set(s);
          next.delete(automation.id);
          return next;
        });
        this.toast.error(
          translate('postStatus.couldNotCancelAutomation'),
          err?.status === 409 ? translate('postStatus.alreadyRanWasAlready') : undefined,
        );
      },
    });
  }

  openFollowUp(): void {
    this.sequenceId.set('');
    this.adding.set(newStep());
    forkJoin({
      sequences: this.sequences.list(),
      connectors: this.connectors.list(),
      destinations: this.connectors.listAllDestinations(),
      catalogue: this.services.list(),
    }).subscribe({
      next: (r) => {
        this.sequenceList.set(r.sequences);
        this.targetOptions.set(targetOptions(r.connectors, r.destinations, r.catalogue));
      },
      error: () => this.toast.error(translate('sequences.couldNotLoadTargets')),
    });
  }

  saveFollowUp(): void {
    const step = this.adding();
    if (!step || !this.canSaveFollowUp()) return;
    const sequenceId = this.sequenceId();
    this.savingFollowUp.set(true);
    this.posts.addFollowUps(this.postId, sequenceId ? { sequenceId } : { step }).subscribe({
      next: () => {
        this.toast.success(translate('postStatus.followUpAdded'));
        this.savingFollowUp.set(false);
        this.adding.set(null);
        this.refreshOnce();
      },
      error: (err) => {
        this.toast.error(translate('postStatus.couldNotAddFollowUp'), err?.error?.error);
        this.savingFollowUp.set(false);
      },
    });
  }

  stopFollowUp(f: PostFollowUp): void {
    this.posts.stopFollowUp(this.postId, f.id).subscribe({
      next: () => {
        this.toast.success(translate('postStatus.followUpStopped'));
        this.refreshOnce();
      },
      error: (err) =>
        this.toast.error(translate('postStatus.couldNotStopFollowUp'), err?.error?.error),
    });
  }

  /** Open the composer on a copy of this not-yet-sent post; saving there replaces it. */
  edit(postId: string): void {
    this.openingEditor.set(true);
    this.posts.duplicate(postId).subscribe({
      next: (prefill) =>
        this.router.navigate(['/compose'], { state: { prefill, replacesPostId: postId } }),
      error: () => {
        this.openingEditor.set(false);
        this.toast.error(translate('postStatus.couldNotLoadPost'));
      },
    });
  }

  /** One-off refresh outside the poll cadence, after cancelling an automation. */
  private refreshOnce(): void {
    this.posts.getStatus(this.postId).subscribe({
      next: (s) => {
        this.status.set(s);
        this.cancellingAutomation.set(new Set());
      },
      error: () => undefined,
    });
  }

  ngOnInit(): void {
    this.start();
    this.connectors.list().subscribe({
      next: (list) =>
        this.connectorNames.set(Object.fromEntries(list.map((c) => [c.id, c.displayName]))),
      error: () => undefined,
    });
  }

  private start(): void {
    // Poll every 3s while the post is still in flight; stop once terminal.
    this.sub = timer(0, 3000)
      .pipe(switchMap(() => this.posts.getStatus(this.postId)))
      .subscribe({
        next: (s) => {
          const first = this.loading();
          this.status.set(s);
          this.loading.set(false);
          if (first) this.scrollToFragment();
          const pending = isRootStatusPending(s.rootStatus);
          this.polling.set(pending);
          if (!pending) this.stop();
        },
        error: (err) => {
          this.loading.set(false);
          this.polling.set(false);
          if (err?.status === 404) {
            this.notFound.set(true);
          } else {
            this.toast.error(translate('postStatus.couldNotLoadPost'));
          }
          this.stop();
        },
      });
  }

  /** The router can't do this for `#comments`: the card isn't there until the post has loaded. */
  private scrollToFragment(): void {
    const fragment = this.route.snapshot.fragment;
    if (!fragment) return;
    afterNextRender(() => this.scroller.scrollToAnchor(fragment), { injector: this.injector });
  }

  private stop(): void {
    this.sub?.unsubscribe();
    this.sub = undefined;
  }

  ngOnDestroy(): void {
    this.stop();
  }
}
