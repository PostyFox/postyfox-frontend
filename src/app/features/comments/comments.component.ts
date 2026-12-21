import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, translate } from '@jsverse/transloco';
import { Subscription } from 'rxjs';
import { CommentInbox, CommentInboxItem } from '../../core/models/api.models';
import { brandFor } from '../../core/models/platforms';
import { CommentsService } from '../../core/services/comments.service';
import { ToastService } from '../../core/services/toast.service';
import { EmptyStateComponent } from '../../shared/components/empty-state.component';
import { PageHeaderComponent } from '../../shared/components/page-header.component';

const PAGE_SIZE = 50;

@Component({
  selector: 'app-comments',
  imports: [
    TranslocoDirective,
    DatePipe,
    FormsModule,
    RouterLink,
    PageHeaderComponent,
    EmptyStateComponent,
  ],
  templateUrl: './comments.component.html',
})
export class CommentsComponent {
  private comments = inject(CommentsService);
  private toast = inject(ToastService);
  private request?: Subscription;

  readonly inbox = signal<CommentInbox | null>(null);
  readonly items = signal<CommentInboxItem[]>([]);
  readonly loading = signal(true);
  readonly loadingMore = signal(false);
  readonly platform = signal('');
  readonly postId = signal('');

  /** Rows the server has sent so far, which can exceed `items` when a page overlapped the last. */
  private readonly fetched = signal(0);
  readonly hasMore = computed(() => this.fetched() < (this.inbox()?.total ?? 0));
  /** There are comments, even if none match the filters. */
  readonly any = computed(() => (this.inbox()?.platforms.length ?? 0) > 0);

  /**
   * The read marker as it was when the page opened, so new comments stay highlighted after opening
   * it has marked them read. Undefined until the first load.
   */
  private viewedAt: string | null | undefined;

  brand = brandFor;

  constructor() {
    this.load();
  }

  isNew(c: CommentInboxItem): boolean {
    return !this.viewedAt || Date.parse(c.fetchedAt) > Date.parse(this.viewedAt);
  }

  filter(platform: string, postId: string): void {
    this.platform.set(platform);
    this.postId.set(postId);
    this.load();
  }

  load(more = false): void {
    this.request?.unsubscribe();
    this.loading.set(!more);
    this.loadingMore.set(more);
    const offset = more ? this.fetched() : 0;
    this.request = this.comments
      .list({ platform: this.platform(), postId: this.postId(), offset, limit: PAGE_SIZE })
      .subscribe({
        next: (r) => {
          this.inbox.set(r);
          // Comments fetched since the last page push rows down, repeating some of them.
          const seen = new Set(more ? this.items().map((c) => c.id) : []);
          this.items.update((old) => [
            ...(more ? old : []),
            ...r.items.filter((c) => !seen.has(c.id)),
          ]);
          // An empty page means the total has shrunk under us: stop offering more.
          this.fetched.set(r.items.length ? offset + r.items.length : r.total);
          this.loading.set(false);
          this.loadingMore.set(false);
          if (this.viewedAt === undefined) {
            this.viewedAt = r.viewedAt;
            this.markViewed(r);
          }
        },
        error: () => {
          this.toast.error(translate('comments.couldNotLoad'));
          this.loading.set(false);
          this.loadingMore.set(false);
        },
      });
  }

  private markViewed(r: CommentInbox): void {
    if (!r.newestFetchedAt || r.newestFetchedAt === r.viewedAt) return;
    // Failing only leaves the unread count up until the next visit.
    this.comments.markViewed(r.newestFetchedAt).subscribe({ error: () => undefined });
  }
}
