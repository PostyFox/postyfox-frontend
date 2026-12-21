import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { translocoTesting } from '../../../testing/transloco-testing';
import { environment } from '../../../environments/environment';
import { CommentInbox, CommentInboxItem } from '../../core/models/api.models';
import { CommentsService } from '../../core/services/comments.service';
import { CommentsComponent } from './comments.component';

const URL = `${environment.apiBaseUrl}/posts/comments`;

function item(id: string, fetchedAt: string): CommentInboxItem {
  return {
    id,
    postId: 'p1',
    postTitle: 'My post',
    platform: 'BlueSky',
    authorName: 'Someone',
    authorUrl: null,
    text: `Text ${id}`,
    url: 'https://example.com/c',
    postedAt: null,
    fetchedAt,
  };
}

const fresh = item('fresh', '2026-12-20T10:00:00Z');
const old = item('old', '2026-12-18T10:00:00Z');

function inbox(items: CommentInboxItem[], extra: Partial<CommentInbox> = {}): CommentInbox {
  return {
    items,
    total: items.length,
    viewedAt: '2026-12-19T10:00:00Z',
    newestFetchedAt: '2026-12-20T10:00:00Z',
    platforms: ['BlueSky'],
    posts: [{ postId: 'p1', title: 'My post' }],
    ...extra,
  };
}

describe('CommentsComponent', () => {
  let fixture: ComponentFixture<CommentsComponent>;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CommentsComponent, translocoTesting()],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(CommentsComponent);
  });

  function respond(body: CommentInbox): HTMLElement {
    http.expectOne((r) => r.url === URL).flush(body);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const newBadges = (el: HTMLElement) =>
    [...el.querySelectorAll('li')].map((li) => !!li.querySelector('.badge'));

  it('flags comments fetched since the last visit, marks them read and refreshes the count', () => {
    const el = respond(inbox([fresh, old]));
    expect(newBadges(el)).toEqual([true, false]);

    const viewed = http.expectOne(`${URL}/viewed`);
    expect(viewed.request.body).toEqual({ upTo: '2026-12-20T10:00:00Z' });
    viewed.flush(null);
    http.expectOne(`${URL}/unread`).flush({ count: 0 });
    expect(TestBed.inject(CommentsService).unread()).toBe(0);
  });

  it('keeps comments flagged when filtering after they were marked read', () => {
    respond(inbox([fresh, old]));
    http.expectOne(`${URL}/viewed`);

    fixture.componentInstance.filter('BlueSky', '');
    const req = http.expectOne((r) => r.url === URL);
    expect(req.request.params.get('platform')).toBe('BlueSky');
    expect(req.request.params.has('postId')).toBe(false);
    req.flush(inbox([fresh], { viewedAt: '2026-12-20T10:00:00Z' }));
    fixture.detectChanges();

    expect(newBadges(fixture.nativeElement)).toEqual([true]);
    http.expectNone(`${URL}/viewed`);
  });

  it('appends the next page without repeating rows', () => {
    respond(inbox([fresh, old], { total: 3 }));
    fixture.componentInstance.load(true);
    const req = http.expectOne((r) => r.url === URL);
    expect(req.request.params.get('offset')).toBe('2');
    req.flush(inbox([old, item('older', '2026-12-17T10:00:00Z')], { total: 4 }));

    expect(fixture.componentInstance.items().map((c) => c.id)).toEqual(['fresh', 'old', 'older']);
    expect(fixture.componentInstance.hasMore()).toBe(false);
  });

  it('shows an empty state and marks nothing read without comments', () => {
    const el = respond(
      inbox([], { viewedAt: null, newestFetchedAt: null, platforms: [], posts: [] }),
    );
    expect(el.textContent).toContain('No comments yet');
    expect(el.querySelector('select')).toBeNull();
    http.expectNone(`${URL}/viewed`);
  });
});
