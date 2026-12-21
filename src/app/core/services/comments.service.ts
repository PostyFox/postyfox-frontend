import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { CommentInbox } from '../models/api.models';

export interface CommentFilter {
  platform?: string;
  postId?: string;
  offset?: number;
  limit?: number;
}

/** `/api/posts/comments`: comments across all posts, and the unread count shown in the menu. */
@Injectable({ providedIn: 'root' })
export class CommentsService {
  private http = inject(HttpClient);
  private base = `${environment.apiBaseUrl}/posts/comments`;

  readonly unread = signal(0);

  list(filter: CommentFilter = {}): Observable<CommentInbox> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(filter)) {
      if (value) params = params.set(key, value);
    }
    return this.http.get<CommentInbox>(this.base, { params });
  }

  /** Keeps the last known count if the request fails. */
  refreshUnread(): void {
    this.http.get<{ count: number }>(`${this.base}/unread`).subscribe({
      next: (r) => this.unread.set(r.count),
      error: () => undefined,
    });
  }

  /** Marks everything fetched up to `upTo` (the inbox's `newestFetchedAt`) as read. */
  markViewed(upTo: string): Observable<void> {
    return this.http
      .post<void>(`${this.base}/viewed`, { upTo })
      .pipe(tap(() => this.refreshUnread()));
  }
}
