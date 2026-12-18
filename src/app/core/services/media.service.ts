import { HttpClient, HttpEvent } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { MediaInfo, MediaLimits, MediaRef } from '../models/api.models';

/** `/api/media`: multipart upload returning a MediaRef to attach to a post. */
@Injectable({ providedIn: 'root' })
export class MediaService {
  private http = inject(HttpClient);
  private base = `${environment.apiBaseUrl}/media`;

  /**
   * Uploads a file, reporting progress along the way. Emits `HttpEventType.UploadProgress` events
   * as the body streams out, then an `HttpEventType.Response` event carrying the `MediaRef`
   * (`event.body`) once the server has stored it — consumers care only about those two event types.
   */
  upload(file: File): Observable<HttpEvent<MediaRef>> {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.http.post<MediaRef>(this.base, form, { reportProgress: true, observe: 'events' });
  }

  /** Size and dimensions of a file uploaded earlier, for media on a reopened post. */
  info(ref: MediaRef): Observable<MediaInfo> {
    return this.http.get<MediaInfo>(`${this.base}/info`, { params: { key: ref.key } });
  }

  /** Downloads a file uploaded earlier, typed as it was uploaded (the server sends a generic type). */
  content(ref: MediaRef): Observable<Blob> {
    return this.http
      .get(`${this.base}/content`, { params: { key: ref.key }, responseType: 'blob' })
      .pipe(map((blob) => new Blob([blob], { type: ref.contentType })));
  }

  /** The gateway's configured upload cap (if any), for blocking an oversized file before it's sent. */
  getLimits(): Observable<MediaLimits> {
    return this.http.get<MediaLimits>(`${this.base}/limits`);
  }
}
