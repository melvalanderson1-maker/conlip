import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { API } from '../../../core/api';

export interface RnpEstado {
  vinculada: boolean;
  ruc_enmascarado?: string;
  estado?: 'pendiente' | 'verificada' | 'error' | 'bloqueada';
  error?: string;
  puede_vincular: boolean;
  conectada?: boolean;
  expira_en?: number;
  sesion_error?: string;
}

@Injectable({ providedIn: 'root' })
export class RnpService {
  private readonly http = inject(HttpClient);
  /** Último estado conocido: lo comparten la página RNP y el header. */
  readonly actual = signal<RnpEstado | null>(null);

  estado(): Observable<RnpEstado> {
    return this.http.get<RnpEstado>(`${API}/rnp/estado`).pipe(tap((e) => this.actual.set(e)));
  }
  latido(): Observable<RnpEstado> {
    return this.http.post<RnpEstado>(`${API}/rnp/latido`, {}).pipe(tap((e) => this.actual.set(e)));
  }
  vincular(ruc: string, clave: string): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean }>(`${API}/rnp/vincular`, { ruc, clave });
  }
  quitar(): Observable<{ ok: boolean }> { return this.http.delete<{ ok: boolean }>(`${API}/rnp/vincular`); }
  probar(): Observable<{ ok: boolean }> { return this.http.post<{ ok: boolean }>(`${API}/rnp/probar`, {}); }
}