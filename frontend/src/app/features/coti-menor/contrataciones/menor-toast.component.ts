import { Component, OnDestroy, OnInit, inject, output, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { API } from '../../../core/api';

interface Resumen {
  ultimo_id: number;
  nuevos: number;
  evaluacion: number;
  culminado: number;
  ejemplos: string[];
}

interface Linea {
  tipo: 'nuevo' | 'evaluacion' | 'culminado';
  texto: string;
}

@Component({
  selector: 'app-menor-toast',
  standalone: true,
  template: `
    @if (lineas().length) {
      <div class="mt" role="status" aria-live="polite">
        <span class="mt-ico">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
        </span>
        <div class="mt-body">
          <small class="mt-titulo">Novedades en contrataciones</small>
          @for (l of lineas(); track l.texto) {
            <div class="mt-linea {{ l.tipo }}"><i></i><span>{{ l.texto }}</span></div>
          }
        </div>
        <button type="button" class="mt-x" aria-label="Cerrar" (click)="cerrar()">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
        <span class="mt-bar"><i></i></span>
      </div>
    }
  `,
  styles: [`
    :host {
      --t-bg: #ffffff; --t-ink: #1b2438; --t-muted: #6b7589; --t-line: #e1e7ee;
      --t-soft: #f3f6f9; --t-acc: #06b86a; --t-acc-soft: #e4f7ee;
    }
    :host-context([data-theme='dark']) {
      --t-bg: #1b2438; --t-ink: #e8edf5; --t-muted: #95a2ba; --t-line: #2a3550;
      --t-soft: #243049; --t-acc: #06b86a; --t-acc-soft: rgb(6 184 106 / .16);
    }
    .mt {
      position: fixed; right: 20px; bottom: calc(20px + env(safe-area-inset-bottom, 0px)); z-index: 9999;
      display: flex; align-items: flex-start; gap: 12px; overflow: hidden;
      width: min(360px, calc(100vw - 32px)); padding: 14px 10px 17px 14px;
      background: var(--t-bg); color: var(--t-ink);
      border: 1px solid var(--t-line); border-radius: 18px;
      box-shadow: 0 14px 34px -14px rgb(27 36 56 / .35);
      font-family: 'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif;
      font-size: 13px; line-height: 1.4;
      animation: mt-in .26s cubic-bezier(.2, .8, .2, 1);
    }
    .mt-ico { flex: none; display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; background: var(--t-acc-soft); color: var(--t-acc); }
    .mt-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; padding-top: 1px; }
    .mt-titulo { font-size: .72rem; font-weight: 600; letter-spacing: .02em; color: var(--t-muted); }
    .mt-linea { display: flex; align-items: center; gap: 8px; font-size: .86rem; font-weight: 600; color: var(--t-ink); }
    .mt-linea i { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--t-muted); }
    .mt-linea.nuevo i { background: #06b86a; }
    .mt-linea.evaluacion i { background: #6d3fe0; }
    .mt-linea.culminado i { background: #d1383a; }
    .mt-x { flex: none; display: grid; place-items: center; width: 28px; height: 28px; border: 0; border-radius: 50%; background: transparent; color: var(--t-muted); cursor: pointer; transition: .15s; }
    .mt-x:hover { background: var(--t-soft); color: var(--t-ink); }
    .mt-bar { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: var(--t-line); }
    .mt-bar i { display: block; height: 100%; background: var(--t-acc); transform-origin: left; animation: mt-bar 6s linear forwards; }
    @keyframes mt-in { from { transform: translateY(12px); opacity: 0; } }
    @keyframes mt-bar { from { transform: scaleX(1); } to { transform: scaleX(0); } }
    @media (max-width: 480px) { .mt { right: 12px; left: 12px; width: auto; } }
    @media (prefers-reduced-motion: reduce) { .mt, .mt-bar i { animation: none; } }
  `],
})
export class MenorToastComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);

  readonly cambio = output<void>();
  readonly lineas = signal<Linea[]>([]);

  private desde: number | null = null;
  private t: ReturnType<typeof setTimeout> | undefined;
  private ocultar: ReturnType<typeof setTimeout> | undefined;

  ngOnInit(): void {
    this.ciclo();
  }

  ngOnDestroy(): void {
    clearTimeout(this.t);
    clearTimeout(this.ocultar);
  }

    cerrar(): void {
    clearTimeout(this.ocultar);
    this.lineas.set([]);
  }

  private ciclo(): void {
    const espera = 8000 + Math.random() * 4000;
    this.t = setTimeout(() => this.consultar(), this.desde === null ? 0 : espera);
  }

  private consultar(): void {
    if (document.hidden) {
      this.ciclo();
      return;
    }

    const url = `${API}/menor/eventos` +
      (this.desde === null ? '' : `?desde_id=${this.desde}`);

    this.http.get<Resumen>(url).subscribe({
      next: r => {
        const primera = this.desde === null;
        this.desde = r.ultimo_id;
        if (!primera) this.mostrar(r);
        this.ciclo();
      },
      error: () => this.ciclo(),
    });
  }

  private mostrar(r: Resumen): void {
    const l: Linea[] = [];

    if (r.nuevos) {
      l.push({
        tipo: 'nuevo',
        texto: r.nuevos === 1 ? '1 nueva contratación vigente' : `${r.nuevos} nuevas contrataciones vigentes`,
      });
    }
    if (r.evaluacion) {
      l.push({
        tipo: 'evaluacion',
        texto: r.evaluacion === 1 ? '1 contratación pasó a evaluación' : `${r.evaluacion} contrataciones pasaron a evaluación`,
      });
    }
    if (r.culminado) {
      l.push({
        tipo: 'culminado',
        texto: r.culminado === 1 ? '1 contratación culminó' : `${r.culminado} contrataciones culminaron`,
      });
    }

    if (!l.length) return;

    this.lineas.set(l);
    this.cambio.emit();

    clearTimeout(this.ocultar);
    this.ocultar = setTimeout(() => this.lineas.set([]), 6000);
  }
}