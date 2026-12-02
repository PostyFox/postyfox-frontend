import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Sequence, SequenceUpsertRequest } from '../models/api.models';

/** `/api/sequences`: reusable follow-up sequence CRUD (issue #36). */
@Injectable({ providedIn: 'root' })
export class SequencesService {
  private http = inject(HttpClient);
  private base = `${environment.apiBaseUrl}/sequences`;

  list(): Observable<Sequence[]> {
    return this.http.get<Sequence[]>(this.base);
  }

  upsert(body: SequenceUpsertRequest): Observable<Sequence> {
    return this.http.put<Sequence>(this.base, body);
  }

  delete(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}`);
  }
}
